import { FileType, ScrapeStatus, SourceKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseWorkbook } from "@/lib/parsers/xlsx";
import { parseDelimited } from "@/lib/parsers/csv";
import { parseHtmlTables, extractFileLinks } from "@/lib/parsers/html";
import { looksLikeScannedPdf, parsePdfTables } from "@/lib/parsers/pdf";
import {
  PARSER_VERSION,
  cellToString,
  detectHeader,
  extractHoldings,
  inferColumnsFromData,
  toNumber,
  type RawHolding,
  type Table,
} from "@/lib/parsers/table";
import { detectFileType, politeFetch } from "../http";
import { storeArtifact } from "../artifact-store";
import { ingestPortfolio } from "../portfolio-ingest";
import type { JobContext } from "../job";
import type { AdapterResult, AdapterRunOptions, SourceAdapter } from "./types";
import { fmtMonth } from "@/lib/util/date";
import { normalizeSecurityName, similarity } from "@/lib/entity/normalize";

/**
 * Generic AMC monthly-portfolio adapter.
 *
 * Every Indian AMC publishes the same regulatory artefact (SEBI monthly
 * portfolio disclosure) in a different wrapper: one big XLSX, one XLSX per
 * scheme, or a PDF. Rather than 12 bespoke scrapers, the differences are
 * expressed as CONFIGURATION and the shared engine does discovery, fetching,
 * archival, parsing, scheme matching, validation and ingestion identically.
 *
 * Anything the configuration cannot explain — a page with no matching links, a
 * workbook with no recognisable header, a PDF with no text layer — is reported
 * as SCRAPER FAILURE — MANUAL REVIEW REQUIRED. It never produces a portfolio.
 */

export type AmcAdapterConfig = {
  key: string;
  name: string;
  houseShortName: string;
  /** Page listing monthly portfolio files. */
  disclosureUrl: string;
  baseUrl: string;
  rateLimitMs?: number;
  expectedLagDays?: number;
  /** Extra tokens that must appear in the link text/URL, e.g. "monthly". */
  requireTokens?: string[];
  /** Tokens that disqualify a link, e.g. "fortnightly", "debt". */
  excludeTokens?: string[];
  /** Market values in the source file, expressed as a multiple of INR crore. */
  marketValueScaleToCr?: number;
  /** Some AMCs publish "% to Net Assets" already in percent; others as a fraction. */
  weightIsFraction?: boolean;
};

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export class AmcPortfolioAdapter implements SourceAdapter {
  readonly kind = SourceKind.AMC_PORTFOLIO;
  readonly parserVersion = PARSER_VERSION;

  constructor(readonly config: AmcAdapterConfig) {}

  get key() { return this.config.key; }
  get name() { return this.config.name; }
  get baseUrl() { return this.config.baseUrl; }
  get houseShortName() { return this.config.houseShortName; }
  get rateLimitMs() { return this.config.rateLimitMs ?? 3000; }
  get expectedLagDays() { return this.config.expectedLagDays ?? 12; }

  async run(ctx: JobContext, options: AdapterRunOptions): Promise<AdapterResult> {
    const messages: string[] = [];
    let snapshotsCreated = 0;
    let filesFetched = 0;
    const fundsCovered = new Set<string>();

    // ---------------------------------------------------------- 1. discover
    const page = await politeFetch(this.config.disclosureUrl, { rateLimitMs: this.rateLimitMs });
    if (!page.ok || !page.body) {
      await ctx.error("discover", `Could not load disclosure page: ${page.error ?? `HTTP ${page.status}`}`, {
        url: this.config.disclosureUrl,
        fatal: true,
      });
      if (page.blockedByRobots) {
        ctx.requireReview(`robots.txt disallows ${this.config.disclosureUrl} — this source cannot be crawled`);
      }
      return { status: "FAILED", snapshotsCreated: 0, fundsCovered: 0, filesFetched: 0, messages: [page.error ?? "fetch failed"] };
    }

    const html = page.body.toString("utf8");
    const links = extractFileLinks(html, page.finalUrl ?? this.config.disclosureUrl);
    const candidates = links.filter((l) => this.matchesPeriod(l.text, l.url, options.periodEnd));
    ctx.counters.filesDiscovered += candidates.length;

    if (candidates.length === 0) {
      ctx.requireReview(
        `No monthly portfolio file matched ${fmtMonth(options.periodEnd)} among ${links.length} links on ${this.config.disclosureUrl} — page layout or naming may have changed`,
      );
      messages.push(`0 of ${links.length} links matched the target month`);
      return { status: "NEEDS_REVIEW", snapshotsCreated: 0, fundsCovered: 0, filesFetched: 0, messages };
    }

    const limit = options.maxFiles ?? 8;
    // ------------------------------------------------------------ 2. fetch
    for (const link of candidates.slice(0, limit)) {
      const prior = await prisma.scrapeArtifact.findFirst({
        where: { sourceId: ctx.job.sourceId, sourceUrl: link.url },
        orderBy: { fetchedAt: "desc" },
      });

      const res = await politeFetch(link.url, {
        rateLimitMs: this.rateLimitMs,
        etag: options.force ? null : prior?.etag ?? null,
        lastModified: options.force ? null : prior?.lastModified ?? null,
      });

      if (res.notModified) {
        messages.push(`unchanged: ${link.url}`);
        continue;
      }
      if (!res.ok || !res.body) {
        await ctx.error("fetch", `Fetch failed: ${res.error ?? `HTTP ${res.status}`}`, { url: link.url });
        continue;
      }

      const fileType = detectFileType(link.url, res.contentType) as FileType;
      const stored = await storeArtifact(this.key, res.body, fileType.toLowerCase());
      filesFetched++;
      ctx.counters.filesFetched += 1;

      // Content-addressed duplicate detection.
      const dupe = await prisma.scrapeArtifact.findUnique({
        where: { sourceId_sha256: { sourceId: ctx.job.sourceId, sha256: stored.sha256 } },
      });
      if (dupe && !options.force) {
        messages.push(`duplicate content (sha256 ${stored.sha256.slice(0, 12)}) — skipped`);
        continue;
      }

      const artifact = await prisma.scrapeArtifact.create({
        data: {
          jobId: ctx.job.id,
          sourceId: ctx.job.sourceId,
          sourceUrl: link.url,
          httpStatus: res.status,
          fileType,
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

      // ------------------------------------------------------------ 3. parse
      let tables: Table[] = [];
      try {
        tables = await this.toTables(res.body, fileType, ctx, link.url);
      } catch (e) {
        await ctx.error("parse", `Parser threw on ${link.url}: ${(e as Error).message}`, { url: link.url });
        await prisma.scrapeArtifact.update({
          where: { id: artifact.id },
          data: { extractionStatus: ScrapeStatus.FAILED, extractionNotes: (e as Error).message.slice(0, 500) },
        });
        continue;
      }

      if (!tables.length) {
        ctx.requireReview(`No tables recovered from ${link.url} (${fileType}) — file format may have changed`);
        await prisma.scrapeArtifact.update({
          where: { id: artifact.id },
          data: { extractionStatus: ScrapeStatus.NEEDS_REVIEW, extractionNotes: "no tables recovered" },
        });
        continue;
      }

      // ------------------------------------- 4. scheme matching + ingestion
      const portfolios = await this.splitIntoPortfolios(tables);
      if (!portfolios.length) {
        ctx.requireReview(`No portfolio-shaped table found in ${link.url} — column headers unrecognised`);
        await prisma.scrapeArtifact.update({
          where: { id: artifact.id },
          data: { extractionStatus: ScrapeStatus.NEEDS_REVIEW, extractionNotes: "no portfolio header recognised" },
        });
        continue;
      }

      let ingestedFromFile = 0;
      for (const p of portfolios) {
        const fund = await this.matchFund(p.schemeName);
        if (!fund) {
          messages.push(`unmatched scheme "${p.schemeName}" — not in tracked universe`);
          continue;
        }
        const result = await ingestPortfolio(ctx, {
          fundId: fund.id,
          periodEnd: options.periodEnd,
          holdings: this.rescaleWeights(p.holdings),
          netAssetsCr: p.netAssetsCr,
          sourceUrl: link.url,
          artifactId: artifact.id,
          parserVersion: this.parserVersion,
          marketValueScaleToCr: this.config.marketValueScaleToCr ?? 1,
        });
        if (result.created) snapshotsCreated++;
        if (result.snapshotId) fundsCovered.add(fund.id);
        ingestedFromFile++;
      }

      await prisma.scrapeArtifact.update({
        where: { id: artifact.id },
        data: {
          extractionStatus: ingestedFromFile ? ScrapeStatus.SUCCESS : ScrapeStatus.NEEDS_REVIEW,
          extractionNotes: `${portfolios.length} portfolios parsed, ${ingestedFromFile} ingested`,
        },
      });
    }

    return {
      status: "OK",
      snapshotsCreated,
      fundsCovered: fundsCovered.size,
      filesFetched,
      messages,
    };
  }

  // ------------------------------------------------------------- internals

  matchesPeriod(text: string, url: string, periodEnd: Date): boolean {
    const hay = `${text} ${url}`.toLowerCase();
    const cfg = this.config;
    if (cfg.excludeTokens?.some((t) => hay.includes(t.toLowerCase()))) return false;
    if (cfg.requireTokens?.some((t) => !hay.includes(t.toLowerCase()))) return false;

    const y = periodEnd.getUTCFullYear();
    const m = periodEnd.getUTCMonth();
    const monthName = MONTH_NAMES[m];
    const yy = String(y).slice(2);
    const mm = String(m + 1).padStart(2, "0");

    // Accept the many ways AMCs date their files.
    const patterns = [
      `${monthName}${y}`, `${monthName}-${y}`, `${monthName}_${y}`, `${monthName} ${y}`,
      `${monthName.slice(0, 3)}${y}`, `${monthName.slice(0, 3)}-${y}`, `${monthName.slice(0, 3)}_${y}`, `${monthName.slice(0, 3)} ${y}`,
      `${monthName.slice(0, 3)}${yy}`, `${monthName.slice(0, 3)}-${yy}`, `${monthName.slice(0, 3)}_${yy}`,
      `${y}${mm}`, `${y}-${mm}`, `${y}_${mm}`, `${mm}${y}`, `${mm}-${y}`, `${mm}_${y}`,
    ];
    return patterns.some((p) => hay.includes(p));
  }

  async toTables(buf: Buffer, fileType: FileType, ctx: JobContext, url: string): Promise<Table[]> {
    switch (fileType) {
      case FileType.XLSX:
      case FileType.XLS:
        return parseWorkbook(buf);
      case FileType.CSV:
      case FileType.TXT:
        return [parseDelimited(buf.toString("utf8"))];
      case FileType.HTML:
        return parseHtmlTables(buf.toString("utf8"));
      case FileType.PDF: {
        const x = await parsePdfTables(buf);
        if (looksLikeScannedPdf(x)) {
          ctx.requireReview(`${url} appears to be a scanned PDF with no text layer — OCR or a manual upload is required`);
          return [];
        }
        return x.tables;
      }
      default:
        ctx.requireReview(`Unsupported file type ${fileType} at ${url}`);
        return [];
    }
  }

  /**
   * A single disclosure file often contains every scheme of the AMC. Each
   * portfolio-shaped table is isolated, and the scheme name is read from the
   * sheet name or the title rows above the column header.
   */
  async splitIntoPortfolios(tables: Table[]): Promise<Array<{ schemeName: string; holdings: RawHolding[]; netAssetsCr: number | null }>> {
    const out: Array<{ schemeName: string; holdings: RawHolding[]; netAssetsCr: number | null }> = [];
    for (const table of tables) {
      const header = detectHeader(table);
      let map = header?.map ?? null;
      let start = header ? header.headerRow + 1 : 0;
      if (!map) {
        map = inferColumnsFromData(table, 0);
        start = 0;
      }
      if (!map) continue;

      const holdings = extractHoldings(table, map, start);
      if (holdings.length < 5) continue;

      out.push({
        schemeName: this.detectSchemeName(table, header?.headerRow ?? 0),
        holdings,
        netAssetsCr: this.detectNetAssets(table),
      });
    }
    return out;
  }

  detectSchemeName(table: Table, headerRow: number): string {
    for (let r = Math.max(0, headerRow - 8); r < headerRow; r++) {
      const row = table.rows[r];
      if (!row) continue;
      const text = row.map(cellToString).filter(Boolean).join(" ").trim();
      if (/\b(fund|scheme|plan)\b/i.test(text) && text.length > 8 && text.length < 160) {
        return text.replace(/portfolio.*$/i, "").replace(/\s+/g, " ").trim();
      }
    }
    return table.sheet ?? `page ${table.page ?? "?"}`;
  }

  detectNetAssets(table: Table): number | null {
    for (const row of table.rows) {
      if (!row) continue;
      const label = row.map(cellToString).join(" ");
      if (/net asset(s)?\b/i.test(label) && !/%/.test(label)) {
        for (const c of row) {
          const n = toNumber(c);
          if (n !== null && n > 1) return n;
        }
      }
    }
    return null;
  }

  /** Normalize fraction-encoded weights (0.031) into percent (3.1). */
  rescaleWeights(holdings: RawHolding[]): RawHolding[] {
    if (!this.config.weightIsFraction) return holdings;
    return holdings.map((h) => ({ ...h, weight: h.weight === null ? null : h.weight * 100 }));
  }

  /** Fuzzy-match a scheme name in a file to a Fund in the tracked universe. */
  async matchFund(schemeName: string) {
    const house = await prisma.fundHouse.findUnique({
      where: { shortName: this.config.houseShortName },
      include: { funds: { where: { active: true } } },
    });
    if (!house) return null;
    const target = normalizeSecurityName(schemeName);
    let best: { id: string; score: number } | null = null;
    for (const f of house.funds) {
      const s = Math.max(
        similarity(target, normalizeSecurityName(f.name)),
        similarity(target, normalizeSecurityName(f.shortName)),
      );
      if (!best || s > best.score) best = { id: f.id, score: s };
    }
    if (!best || best.score < 0.82) return null;
    return house.funds.find((f) => f.id === best!.id) ?? null;
  }
}
