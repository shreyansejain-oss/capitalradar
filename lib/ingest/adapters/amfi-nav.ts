import { FileType, ScrapeStatus, SourceKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PARSER_VERSION } from "@/lib/parsers/table";
import { politeFetch } from "../http";
import { storeArtifact } from "../artifact-store";
import type { JobContext } from "../job";
import type { AdapterResult, AdapterRunOptions, SourceAdapter } from "./types";

/**
 * AMFI NAVAll — the canonical, freely-published scheme master + daily NAV feed.
 *
 * Format is a pipe-delimited text file grouped by AMC, with section lines:
 *   Scheme Code|ISIN Div Payout/Growth|ISIN Div Reinvestment|Scheme Name|NAV|Date
 *
 * This adapter is the backbone of the fund universe: it supplies scheme codes,
 * ISINs and the NAV series that FundPerformance and every alpha figure derive
 * from. It updates existing funds and records NAVs; it deliberately does NOT
 * auto-create funds, because the tracked universe is a curated decision.
 */
export class AmfiNavAdapter implements SourceAdapter {
  readonly key = "amfi.nav";
  readonly name = "AMFI — NAVAll daily feed";
  readonly kind = SourceKind.AMFI;
  readonly parserVersion = PARSER_VERSION;
  readonly baseUrl = "https://www.amfiindia.com";
  readonly rateLimitMs = 3000;
  readonly expectedLagDays = 1;

  /** Full daily file. AMFI also exposes a date-ranged historical endpoint. */
  static readonly NAV_ALL_URL = "https://www.amfiindia.com/spages/NAVAll.txt";

  async run(ctx: JobContext, options: AdapterRunOptions): Promise<AdapterResult> {
    const messages: string[] = [];
    ctx.counters.filesDiscovered += 1;

    const prior = await prisma.scrapeArtifact.findFirst({
      where: { sourceId: ctx.job.sourceId, sourceUrl: AmfiNavAdapter.NAV_ALL_URL },
      orderBy: { fetchedAt: "desc" },
    });

    const res = await politeFetch(AmfiNavAdapter.NAV_ALL_URL, {
      rateLimitMs: this.rateLimitMs,
      etag: options.force ? null : prior?.etag ?? null,
      lastModified: options.force ? null : prior?.lastModified ?? null,
      timeoutMs: 120_000,
    });

    if (res.notModified) {
      return { status: "UNCHANGED", snapshotsCreated: 0, fundsCovered: 0, filesFetched: 0, messages: ["NAVAll unchanged since last fetch"] };
    }
    if (!res.ok || !res.body) {
      await ctx.error("fetch", `NAVAll fetch failed: ${res.error ?? `HTTP ${res.status}`}`, {
        url: AmfiNavAdapter.NAV_ALL_URL,
        fatal: true,
      });
      return { status: "FAILED", snapshotsCreated: 0, fundsCovered: 0, filesFetched: 0, messages: [res.error ?? "fetch failed"] };
    }

    ctx.counters.filesFetched += 1;
    const stored = await storeArtifact(this.key, res.body, "txt");
    const artifact = await prisma.scrapeArtifact.create({
      data: {
        jobId: ctx.job.id,
        sourceId: ctx.job.sourceId,
        sourceUrl: AmfiNavAdapter.NAV_ALL_URL,
        httpStatus: res.status,
        fileType: FileType.TXT,
        contentType: res.contentType,
        byteSize: stored.byteSize,
        sha256: stored.sha256,
        storagePath: stored.storagePath,
        etag: res.etag,
        lastModified: res.lastModified,
        parserVersion: this.parserVersion,
        extractionStatus: ScrapeStatus.RUNNING,
      },
    });

    const parsed = parseNavAll(res.body.toString("utf8"));
    ctx.counters.rowsParsed += parsed.rows.length;

    if (parsed.rows.length < 1000) {
      ctx.requireReview(`NAVAll returned only ${parsed.rows.length} scheme rows (expected 10,000+) — feed format may have changed`);
    }

    // Match against the curated universe by AMFI scheme code, then by ISIN.
    let updated = 0;
    let navPoints = 0;
    const funds = await prisma.fund.findMany({ select: { id: true, amfiSchemeCode: true, isin: true } });
    const byCode = new Map(funds.filter((f) => f.amfiSchemeCode).map((f) => [f.amfiSchemeCode!, f.id]));
    const byIsin = new Map(funds.filter((f) => f.isin).map((f) => [f.isin!, f.id]));

    for (const row of parsed.rows) {
      const fundId = byCode.get(row.schemeCode) ?? (row.isinGrowth ? byIsin.get(row.isinGrowth) : undefined);
      if (!fundId) continue;
      if (row.nav === null || !row.date) continue;
      await prisma.fundNav.upsert({
        where: { fundId_date: { fundId, date: row.date } },
        create: { fundId, date: row.date, nav: row.nav },
        update: { nav: row.nav },
      });
      navPoints++;
      if (row.isinGrowth) {
        await prisma.fund.update({ where: { id: fundId }, data: { isin: row.isinGrowth } }).catch(() => {});
      }
      updated++;
    }

    ctx.counters.rowsPersisted += navPoints;
    await prisma.scrapeArtifact.update({
      where: { id: artifact.id },
      data: {
        extractionStatus: ScrapeStatus.SUCCESS,
        extractionNotes: `${parsed.rows.length} schemes parsed across ${parsed.houses.size} AMCs; ${navPoints} NAV points stored for the tracked universe`,
      },
    });
    messages.push(`${parsed.rows.length} schemes parsed, ${navPoints} NAV points matched to the universe`);

    return { status: "OK", snapshotsCreated: 0, fundsCovered: updated, filesFetched: 1, messages };
  }
}

export type NavRow = {
  schemeCode: string;
  isinGrowth: string | null;
  isinReinvest: string | null;
  schemeName: string;
  nav: number | null;
  date: Date | null;
  houseName: string;
  category: string;
};

export function parseNavAll(text: string): { rows: NavRow[]; houses: Set<string> } {
  const rows: NavRow[] = [];
  const houses = new Set<string>();
  let currentHouse = "";
  let currentCategory = "";

  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith("Scheme Code")) continue;

    if (!t.includes(";")) {
      // Section lines: category headings contain "Schemes(", AMC names do not.
      if (/schemes?\s*\(/i.test(t)) currentCategory = t;
      else {
        currentHouse = t;
        houses.add(t);
      }
      continue;
    }

    const parts = t.split(";");
    if (parts.length < 6) continue;
    const [code, isinG, isinR, name, navStr, dateStr] = parts;
    rows.push({
      schemeCode: code.trim(),
      isinGrowth: cleanOrNull(isinG),
      isinReinvest: cleanOrNull(isinR),
      schemeName: name.trim(),
      nav: parseNav(navStr),
      date: parseAmfiDate(dateStr),
      houseName: currentHouse,
      category: currentCategory,
    });
  }
  return { rows, houses };
}

function cleanOrNull(s: string): string | null {
  const t = (s ?? "").trim();
  return !t || t === "-" || t === "N.A." ? null : t;
}

function parseNav(s: string): number | null {
  const n = Number((s ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

const MONTH_ABBR: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** AMFI dates look like "10-Sep-2026". */
export function parseAmfiDate(s: string): Date | null {
  const m = (s ?? "").trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (!m) return null;
  const month = MONTH_ABBR[m[2].toLowerCase()];
  if (month === undefined) return null;
  return new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
}
