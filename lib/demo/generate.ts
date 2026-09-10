import { AssetType, FundCategory, Provenance, ResolutionMethod, SourceKind, ScrapeStatus, FileType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/util/slug";
import { monthEnd } from "@/lib/util/date";
import { normalizeSecurityName } from "@/lib/entity/normalize";
import { BENCHMARKS, FUNDS, HOUSES, MANAGERS, SECTORS, STOCKS, THEMES, type Theme } from "./universe";

/**
 * DEMO DATA GENERATOR
 *
 * Produces a self-consistent, deterministic simulation of the Indian active
 * equity fund universe: 60 schemes, 31 managers, ~130 stocks, 24 monthly
 * portfolios each, plus daily NAV and price series.
 *
 * It is a SIMULATION, written with provenance = DEMO. Its purpose is to let the
 * scoring, signal, rotation, disagreement and backtesting engines be exercised
 * and evaluated end-to-end without live source access. It is not, and must never
 * be presented as, information about real schemes or securities.
 *
 * The simulation is structured rather than random: funds have persistent style
 * preferences, positions evolve with momentum, and narrative THEMES drive
 * coordinated multi-month accumulation, distribution and genuine disagreement —
 * so the radar surfaces patterns that have a knowable ground truth.
 */

const DEMO = Provenance.DEMO;

// ------------------------------------------------------------------- random

/** Deterministic PRNG so every seed run produces the identical dataset. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rnd: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function pick<T>(rnd: () => number, xs: T[]): T {
  return xs[Math.floor(rnd() * xs.length)];
}

/** Build a structurally valid ISIN with a correct check digit. */
export function synthIsin(index: number): string {
  const body = `INE${String(index).padStart(6, "0")}01`;
  const digits = body
    .split("")
    .map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55)))
    .join("");
  let sum = 0;
  let dbl = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return `${body}${(10 - (sum % 10)) % 10}`;
}

function capBand(cap: number): "LARGE" | "MID" | "SMALL" {
  if (cap >= 100000) return "LARGE";
  if (cap >= 25000) return "MID";
  return "SMALL";
}

// ---------------------------------------------------------------- structure

export type GenerateOptions = {
  months?: number;
  seed?: number;
  asOf?: Date;
  onProgress?: (msg: string) => void;
};

export async function generateDemoData(opts: GenerateOptions = {}) {
  const months = opts.months ?? 24;
  const seed = opts.seed ?? 20260910;
  const asOf = opts.asOf ?? new Date();
  const rnd = mulberry32(seed);
  const log = opts.onProgress ?? (() => {});

  // The most recent month for which portfolios would realistically exist.
  const latestPeriod = monthEnd(new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() - 1, 15)));
  const periods: Date[] = [];
  for (let i = months - 1; i >= 0; i--) {
    periods.push(monthEnd(new Date(Date.UTC(latestPeriod.getUTCFullYear(), latestPeriod.getUTCMonth() - i, 15))));
  }

  await clearDemoData();
  log("cleared previous demo data");

  // ------------------------------------------------------------ 1. sectors
  const sectorIds = new Map<string, string>();
  for (const s of SECTORS) {
    const row = await prisma.sector.upsert({
      where: { name: s.name },
      create: { name: s.name, macroGroup: s.macroGroup },
      update: { macroGroup: s.macroGroup },
    });
    sectorIds.set(s.name, row.id);
  }

  // ------------------------------------------------------------- 2. stocks
  const stockIds = new Map<string, string>();
  const stockMeta = new Map<string, { id: string; symbol: string; sector: string; cap: number; band: string }>();
  let isinCounter = 100;
  for (const [name, symbol, sector, cap] of STOCKS) {
    const isin = synthIsin(isinCounter++);
    const row = await prisma.stock.create({
      data: {
        isin, nseSymbol: symbol, name,
        normalizedName: normalizeSecurityName(name),
        slug: slugify(symbol),
        sectorId: sectorIds.get(sector),
        industry: sector,
        marketCapCr: cap,
        marketCapBand: capBand(cap),
        provenance: DEMO,
      },
    });
    stockIds.set(symbol, row.id);
    stockMeta.set(symbol, { id: row.id, symbol, sector, cap, band: capBand(cap) });
    await prisma.stockAlias.create({
      data: {
        stockId: row.id, rawName: name, normalized: normalizeSecurityName(name),
        isin, method: ResolutionMethod.ISIN, confidence: 1, verified: true,
      },
    });
  }
  log(`${STOCKS.length} stocks`);

  // Benchmarks are stored as non-listed Stock entities with price series, so the
  // alpha calculation and the backtester read from one shared source.
  const benchmarkIds = new Map<string, string>();
  for (const b of BENCHMARKS) {
    const row = await prisma.stock.create({
      data: {
        nseSymbol: b.symbol, name: b.name,
        normalizedName: normalizeSecurityName(b.name),
        slug: slugify(b.symbol), listed: false, provenance: DEMO,
      },
    });
    benchmarkIds.set(b.symbol, row.id);
  }

  // -------------------------------------------------------------- 3. houses
  const houseIds = new Map<string, string>();
  for (const [name, shortName, website] of HOUSES) {
    const row = await prisma.fundHouse.create({
      data: { name, shortName, website, provenance: DEMO },
    });
    houseIds.set(shortName, row.id);
  }

  // --------------------------------------------------------------- 4. funds
  type FundRuntime = {
    id: string; shortName: string; category: FundCategory; aumCr: number;
    benchmark: string; skill: number;
    /** Style profile that makes each fund's portfolio persistent and distinct. */
    capBias: { LARGE: number; MID: number; SMALL: number };
    sectorTilt: Map<string, number>;
    targetHoldings: number;
    turnover: number;
    maxWeight: number;
  };
  const funds: FundRuntime[] = [];
  let schemeCode = 100000;

  for (const [name, shortName, houseShort, category, aumCr, benchmark, skill] of FUNDS) {
    const row = await prisma.fund.create({
      data: {
        houseId: houseIds.get(houseShort)!,
        name, shortName,
        amfiSchemeCode: String(schemeCode++),
        isin: synthIsin(isinCounter++),
        category: category as FundCategory,
        benchmark, aumCr,
        inceptionDate: new Date(Date.UTC(2013 + Math.floor(rnd() * 6), Math.floor(rnd() * 12), 1)),
        expenseRatio: 0.5 + rnd() * 1.2,
        provenance: DEMO,
      },
    });

    const capBias = capBiasFor(category, rnd);
    const sectorTilt = new Map<string, number>();
    for (const s of SECTORS) sectorTilt.set(s.name, 0.75 + rnd() * 0.7);
    // Give each fund two pronounced sector convictions.
    for (let i = 0; i < 2; i++) {
      const s = pick(rnd, SECTORS);
      sectorTilt.set(s.name, 1.6 + rnd() * 0.9);
    }

    funds.push({
      id: row.id, shortName, category: category as FundCategory, aumCr, benchmark, skill,
      capBias, sectorTilt,
      targetHoldings: targetHoldingsFor(category as FundCategory, rnd),
      turnover: 0.06 + rnd() * 0.14,
      maxWeight: category === "FOCUSED" ? 9 + rnd() * 2 : 6 + rnd() * 3,
    });
  }
  log(`${funds.length} funds`);

  // ------------------------------------------------------------ 5. managers
  const fundByShort = new Map(funds.map((f) => [f.shortName, f]));
  for (const [name, houseShort, fundShorts, startYear] of MANAGERS) {
    const manager = await prisma.fundManager.create({
      data: {
        houseId: houseIds.get(houseShort)!,
        name,
        slug: slugify(`${houseShort}-${name}`),
        since: new Date(Date.UTC(startYear, 3, 1)),
        provenance: DEMO,
      },
    });
    for (const fs of fundShorts) {
      const f = fundByShort.get(fs);
      if (!f) continue;
      await prisma.managerTenure.create({
        data: {
          managerId: manager.id, fundId: f.id,
          startDate: new Date(Date.UTC(startYear, 3, 1)),
          isPrimary: true,
        },
      });
    }
  }
  log(`${MANAGERS.length} managers`);

  // ------------------------------------------- 6. price + benchmark series
  const firstDate = new Date(Date.UTC(periods[0].getUTCFullYear(), periods[0].getUTCMonth() - 14, 1));
  const priceSeries = await generatePrices(rnd, stockMeta, benchmarkIds, firstDate, latestPeriod, periods);
  log("price and benchmark series");

  // ------------------------------------------------ 7. monthly portfolios
  const dataSource = await prisma.dataSource.upsert({
    where: { key: "demo.generator" },
    create: {
      key: "demo.generator",
      name: "Demo data generator (SIMULATED)",
      kind: SourceKind.SYNTHETIC,
      baseUrl: "internal://demo",
      provenance: DEMO,
      enabled: true,
      health: "HEALTHY",
      notes: "Deterministic simulation. Never mixed with LIVE data.",
    },
    update: { health: "HEALTHY" },
  });

  const job = await prisma.scrapeJob.create({
    data: {
      sourceId: dataSource.id,
      target: `demo simulation ${periods.length} months`,
      status: ScrapeStatus.RUNNING,
      parserVersion: "demo-1.0.0",
      provenance: DEMO,
    },
  });

  const artifact = await prisma.scrapeArtifact.create({
    data: {
      jobId: job.id, sourceId: dataSource.id,
      sourceUrl: "internal://demo/simulation",
      httpStatus: 200, fileType: FileType.JSON,
      sha256: `demo-${seed}-${periods.length}-${Date.now()}`, parserVersion: "demo-1.0.0",
      extractionStatus: ScrapeStatus.SUCCESS,
      extractionNotes: "SIMULATED data — not sourced from any AMC",
    },
  });

  // Persistent portfolio state per fund, carried month to month.
  const portfolios = new Map<string, Map<string, number>>();
  for (const f of funds) portfolios.set(f.id, seedPortfolio(rnd, f, stockMeta));

  let snapshotCount = 0;
  let holdingCount = 0;

  for (let pi = 0; pi < periods.length; pi++) {
    const periodEnd = periods[pi];
    const monthsAgo = periods.length - 1 - pi;

    for (const f of funds) {
      const book = portfolios.get(f.id)!;
      evolvePortfolio(rnd, f, book, stockMeta, monthsAgo, priceSeries, periodEnd);

      const entries = [...book.entries()].filter(([, w]) => w > 0.01).sort((a, b) => b[1] - a[1]);
      const equityTotal = entries.reduce((a, [, w]) => a + w, 0);
      // Normalise to a realistic 92-98% equity allocation, rest cash.
      const targetEquity = 92 + rnd() * 6;
      const scale = targetEquity / equityTotal;
      const cash = 100 - targetEquity;

      const snapshot = await prisma.monthlyPortfolioSnapshot.create({
        data: {
          fundId: f.id, periodEnd, version: 1, isCurrent: true,
          jobId: job.id, artifactId: artifact.id,
          sourceUrl: "internal://demo/simulation",
          parserVersion: "demo-1.0.0",
          netAssetsCr: f.aumCr,
          equityWeightSum: targetEquity,
          totalWeightSum: 100,
          holdingsCount: entries.length + 1,
          validated: true,
          provenance: DEMO,
        },
      });

      type HoldingRow = {
        snapshotId: string; fundId: string; stockId: string | null; snapshotDate: Date;
        rawName: string; rawIsin: string | null; assetType: AssetType; shares: number | null;
        marketValueCr: number; portfolioWeight: number;
        resolutionMethod: ResolutionMethod; resolutionConfidence: number; provenance: Provenance;
      };

      const rows: HoldingRow[] = entries.map(([symbol, w]) => {
        const meta = stockMeta.get(symbol)!;
        const weight = w * scale;
        return {
          snapshotId: snapshot.id, fundId: f.id, stockId: meta.id,
          snapshotDate: periodEnd,
          rawName: STOCKS.find((s) => s[1] === symbol)![0],
          rawIsin: null,
          assetType: AssetType.EQUITY,
          shares: Math.round(((weight / 100) * f.aumCr * 1e7) / (priceSeries.stockPrice(symbol, periodEnd) || 1)),
          marketValueCr: (weight / 100) * f.aumCr,
          portfolioWeight: Math.round(weight * 10000) / 10000,
          resolutionMethod: ResolutionMethod.ISIN,
          resolutionConfidence: 1,
          provenance: DEMO,
        };
      });
      rows.push({
        snapshotId: snapshot.id, fundId: f.id, stockId: null,
        snapshotDate: periodEnd,
        rawName: "TREPS / Net Current Assets",
        rawIsin: null,
        assetType: AssetType.CASH,
        shares: null,
        marketValueCr: (cash / 100) * f.aumCr,
        portfolioWeight: Math.round(cash * 10000) / 10000,
        resolutionMethod: ResolutionMethod.UNRESOLVED,
        resolutionConfidence: 1,
        provenance: DEMO,
      });

      await prisma.fundHolding.createMany({ data: rows, skipDuplicates: true });
      snapshotCount++;
      holdingCount += rows.length;
    }
    log(`portfolios ${pi + 1}/${periods.length} (${periodEnd.toISOString().slice(0, 10)})`);
  }

  await prisma.scrapeJob.update({
    where: { id: job.id },
    data: {
      status: ScrapeStatus.SUCCESS,
      finishedAt: new Date(),
      filesDiscovered: 1, filesFetched: 1,
      rowsParsed: holdingCount, rowsPersisted: holdingCount,
      summary: `SIMULATED: ${snapshotCount} snapshots across ${funds.length} funds and ${periods.length} months`,
    },
  });
  await prisma.dataSource.update({
    where: { id: dataSource.id },
    data: { lastSuccessAt: new Date(), lastAttemptAt: new Date(), health: "HEALTHY" },
  });

  // -------------------------------------------------------- 8. fund NAVs
  await generateNavs(rnd, funds, priceSeries, firstDate, latestPeriod);
  log("fund NAV series");

  return { periods, funds: funds.length, snapshots: snapshotCount, holdings: holdingCount, stocks: STOCKS.length };
}

// ----------------------------------------------------------------- helpers

function capBiasFor(category: string, rnd: () => number) {
  const j = () => 0.9 + rnd() * 0.2;
  switch (category) {
    case "LARGE_CAP": return { LARGE: 0.82 * j(), MID: 0.15 * j(), SMALL: 0.03 * j() };
    case "MID_CAP": return { LARGE: 0.14 * j(), MID: 0.7 * j(), SMALL: 0.16 * j() };
    case "SMALL_CAP": return { LARGE: 0.06 * j(), MID: 0.24 * j(), SMALL: 0.7 * j() };
    case "LARGE_AND_MID_CAP": return { LARGE: 0.45 * j(), MID: 0.45 * j(), SMALL: 0.1 * j() };
    case "MULTICAP": return { LARGE: 0.42 * j(), MID: 0.32 * j(), SMALL: 0.26 * j() };
    case "FOCUSED": return { LARGE: 0.6 * j(), MID: 0.3 * j(), SMALL: 0.1 * j() };
    case "VALUE":
    case "CONTRA": return { LARGE: 0.55 * j(), MID: 0.32 * j(), SMALL: 0.13 * j() };
    case "AGGRESSIVE_HYBRID": return { LARGE: 0.72 * j(), MID: 0.22 * j(), SMALL: 0.06 * j() };
    default: return { LARGE: 0.55 * j(), MID: 0.31 * j(), SMALL: 0.14 * j() };
  }
}

function targetHoldingsFor(category: FundCategory, rnd: () => number): number {
  switch (category) {
    case "FOCUSED": return 24 + Math.floor(rnd() * 6);
    case "SMALL_CAP": return 62 + Math.floor(rnd() * 30);
    case "MID_CAP": return 52 + Math.floor(rnd() * 22);
    case "LARGE_CAP": return 42 + Math.floor(rnd() * 15);
    default: return 48 + Math.floor(rnd() * 24);
  }
}

type StockMeta = Map<string, { id: string; symbol: string; sector: string; cap: number; band: string }>;

function affinity(f: { capBias: Record<string, number>; sectorTilt: Map<string, number> }, meta: { sector: string; band: string }) {
  return (f.capBias[meta.band] ?? 0.1) * (f.sectorTilt.get(meta.sector) ?? 1);
}

function seedPortfolio(rnd: () => number, f: { capBias: Record<string, number>; sectorTilt: Map<string, number>; targetHoldings: number; maxWeight: number }, stockMeta: StockMeta): Map<string, number> {
  const scored = [...stockMeta.values()]
    .map((m) => ({ symbol: m.symbol, score: affinity(f, m) * (0.5 + rnd()) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, f.targetHoldings);

  const book = new Map<string, number>();
  const total = scored.reduce((a, s) => a + s.score, 0);
  for (const s of scored) {
    book.set(s.symbol, Math.min(f.maxWeight, (s.score / total) * 100));
  }
  return book;
}

/** One month of portfolio evolution: drift, active trades, theme participation. */
function evolvePortfolio(
  rnd: () => number,
  f: { id: string; skill: number; turnover: number; maxWeight: number; targetHoldings: number; capBias: Record<string, number>; sectorTilt: Map<string, number> },
  book: Map<string, number>,
  stockMeta: StockMeta,
  monthsAgo: number,
  prices: PriceSeries,
  periodEnd: Date,
) {
  // 1. Price drift moves weights even with no trading.
  for (const [symbol, w] of book) {
    const r = prices.monthlyReturn(symbol, periodEnd);
    book.set(symbol, w * (1 + r));
  }

  // 2. Theme participation — the coordinated, knowable ground truth.
  for (const theme of THEMES) {
    if (monthsAgo > theme.startMonthsAgo || monthsAgo < theme.endMonthsAgo) continue;
    if (!participates(f.id, theme, rnd)) continue;
    for (const symbol of theme.symbols) {
      const meta = stockMeta.get(symbol);
      if (!meta) continue;
      const current = book.get(symbol) ?? 0;
      const aff = affinity(f, meta);
      if (theme.kind === "ACCUMULATE") {
        if (aff < 0.06) continue;
        const step = theme.intensity * (0.12 + rnd() * 0.4) * (1 + aff);
        book.set(symbol, Math.min(f.maxWeight, current + step));
      } else if (theme.kind === "DISTRIBUTE") {
        if (current <= 0) continue;
        const step = theme.intensity * (0.15 + rnd() * 0.45);
        book.set(symbol, Math.max(0, current - step));
      } else {
        // SPLIT: half the participants buy, half sell — real disagreement.
        const bullish = hash(`${f.id}:${theme.key}`) % 2 === 0;
        if (bullish) {
          if (aff < 0.05) continue;
          book.set(symbol, Math.min(f.maxWeight, current + theme.intensity * (0.1 + rnd() * 0.35)));
        } else if (current > 0) {
          book.set(symbol, Math.max(0, current - theme.intensity * (0.12 + rnd() * 0.4)));
        }
      }
    }
  }

  // 3. Idiosyncratic active trades sized by the fund's turnover.
  const tradeCount = Math.max(1, Math.round(book.size * f.turnover * (0.6 + rnd() * 0.8)));
  const symbols = [...book.keys()];
  for (let i = 0; i < tradeCount; i++) {
    const symbol = pick(rnd, symbols);
    const meta = stockMeta.get(symbol);
    if (!meta) continue;
    const cur = book.get(symbol) ?? 0;
    // Skilled funds trade with a mild edge relative to the next month's move.
    const edge = (f.skill - 0.5) * 0.6;
    const delta = gauss(rnd) * 0.25 + edge * (rnd() - 0.35);
    book.set(symbol, Math.max(0, Math.min(f.maxWeight, cur + delta)));
  }

  // 4. Occasional full exits and fresh initiations.
  if (rnd() < 0.55) {
    const tail = [...book.entries()].filter(([, w]) => w > 0 && w < 0.35);
    if (tail.length) {
      const [symbol] = pick(rnd, tail);
      book.set(symbol, 0);
    }
  }
  const initiations = rnd() < 0.6 ? 1 + Math.floor(rnd() * 2) : 0;
  for (let i = 0; i < initiations; i++) {
    const candidates = [...stockMeta.values()].filter((m) => (book.get(m.symbol) ?? 0) === 0);
    if (!candidates.length) break;
    const weighted = candidates
      .map((m) => ({ m, s: affinity(f, m) * (0.3 + rnd()) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 12);
    if (!weighted.length) break;
    const chosen = pick(rnd, weighted).m;
    book.set(chosen.symbol, 0.3 + rnd() * 0.9);
  }

  // 5. Keep the book near its target size.
  const live = [...book.entries()].filter(([, w]) => w > 0.01);
  if (live.length > f.targetHoldings + 8) {
    live.sort((a, b) => a[1] - b[1]);
    for (let i = 0; i < live.length - f.targetHoldings; i++) book.set(live[i][0], 0);
  }
}

function participates(fundId: string, theme: Theme, _rnd: () => number): boolean {
  // Deterministic per (fund, theme) so participation is stable across months —
  // that persistence is what creates multi-month accumulation streaks.
  return (hash(`${fundId}:${theme.key}`) % 1000) / 1000 < theme.participation;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

// ------------------------------------------------------------ price series

export type PriceSeries = {
  stockPrice: (symbol: string, date: Date) => number;
  monthlyReturn: (symbol: string, monthEndDate: Date) => number;
};

async function generatePrices(
  rnd: () => number,
  stockMeta: StockMeta,
  benchmarkIds: Map<string, string>,
  from: Date,
  to: Date,
  periods: Date[],
): Promise<PriceSeries> {
  const dates: Date[] = [];
  const cursor = new Date(from);
  while (cursor <= to) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) dates.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const themeBySymbol = new Map<string, Theme>();
  for (const t of THEMES) for (const s of t.symbols) themeBySymbol.set(s, t);

  const paths = new Map<string, Map<number, number>>();
  const monthlyReturns = new Map<string, Map<number, number>>();

  // --- stocks ---
  for (const meta of stockMeta.values()) {
    const theme = themeBySymbol.get(meta.symbol);
    const baseDrift = 0.09 + rnd() * 0.12 + (meta.band === "SMALL" ? 0.04 : meta.band === "MID" ? 0.02 : 0);
    const vol = (meta.band === "SMALL" ? 0.34 : meta.band === "MID" ? 0.28 : 0.21) * (0.85 + rnd() * 0.35);
    let price = 80 + rnd() * 3000;
    const path = new Map<number, number>();
    const rows: Array<{ stockId: string; date: Date; open: number; high: number; low: number; close: number; volume: number; adjClose: number; provenance: Provenance }> = [];

    for (const d of dates) {
      const monthsAgo = monthsFromEnd(d, periods);
      let drift = baseDrift;
      if (theme) {
        const inWindow = monthsAgo <= theme.startMonthsAgo && monthsAgo >= theme.endMonthsAgo;
        if (inWindow) {
          // Accumulated names tend to work; distributed names tend to lag. The
          // effect is deliberately partial — signals must not be tautological.
          if (theme.kind === "ACCUMULATE") drift += 0.16 * theme.intensity;
          else if (theme.kind === "DISTRIBUTE") drift -= 0.13 * theme.intensity;
        }
      }
      const dt = 1 / 252;
      const r = drift * dt + vol * Math.sqrt(dt) * gauss(rnd);
      price = Math.max(1, price * (1 + r));
      const open = price * (1 + gauss(rnd) * 0.003);
      const high = Math.max(open, price) * (1 + Math.abs(gauss(rnd)) * 0.004);
      const low = Math.min(open, price) * (1 - Math.abs(gauss(rnd)) * 0.004);
      path.set(d.getTime(), price);
      rows.push({
        stockId: meta.id, date: d,
        open: r2(open), high: r2(high), low: r2(low), close: r2(price),
        volume: Math.round(50000 + rnd() * 4000000),
        adjClose: r2(price), provenance: DEMO,
      });
    }
    paths.set(meta.symbol, path);

    // Month-end to month-end returns, used to drift portfolio weights.
    const mr = new Map<number, number>();
    for (let i = 1; i < periods.length; i++) {
      const prev = nearestPrice(path, periods[i - 1]);
      const cur = nearestPrice(path, periods[i]);
      if (prev && cur) mr.set(periods[i].getTime(), cur / prev - 1);
    }
    monthlyReturns.set(meta.symbol, mr);

    for (let i = 0; i < rows.length; i += 800) {
      await prisma.stockPrice.createMany({ data: rows.slice(i, i + 800), skipDuplicates: true });
    }
  }

  // --- benchmarks ---
  for (const b of BENCHMARKS) {
    const id = benchmarkIds.get(b.symbol)!;
    let level = 10000 + rnd() * 6000;
    const rows: Array<{ stockId: string; date: Date; close: number; adjClose: number; provenance: Provenance }> = [];
    for (const d of dates) {
      const dt = 1 / 252;
      level = Math.max(1, level * (1 + b.drift * dt + b.vol * Math.sqrt(dt) * gauss(rnd)));
      rows.push({ stockId: id, date: d, close: r2(level), adjClose: r2(level), provenance: DEMO });
    }
    for (let i = 0; i < rows.length; i += 800) {
      await prisma.stockPrice.createMany({ data: rows.slice(i, i + 800), skipDuplicates: true });
    }
  }

  return {
    stockPrice: (symbol, date) => nearestPrice(paths.get(symbol), date) ?? 0,
    monthlyReturn: (symbol, monthEndDate) => monthlyReturns.get(symbol)?.get(monthEndDate.getTime()) ?? 0,
  };
}

function nearestPrice(path: Map<number, number> | undefined, date: Date): number | null {
  if (!path) return null;
  for (let i = 0; i < 8; i++) {
    const t = date.getTime() - i * 86400000;
    const v = path.get(t);
    if (v !== undefined) return v;
  }
  return null;
}

function monthsFromEnd(d: Date, periods: Date[]): number {
  const last = periods[periods.length - 1];
  return (last.getUTCFullYear() - d.getUTCFullYear()) * 12 + (last.getUTCMonth() - d.getUTCMonth());
}

async function generateNavs(
  rnd: () => number,
  funds: Array<{ id: string; skill: number; benchmark: string }>,
  _prices: PriceSeries,
  from: Date,
  to: Date,
) {
  const benchStocks = new Map<string, Map<number, number>>();
  for (const b of BENCHMARKS) {
    const stock = await prisma.stock.findFirst({ where: { nseSymbol: b.symbol, provenance: DEMO } });
    if (!stock) continue;
    const rows = await prisma.stockPrice.findMany({
      where: { stockId: stock.id }, orderBy: { date: "asc" }, select: { date: true, close: true },
    });
    benchStocks.set(b.symbol, new Map(rows.map((r) => [r.date.getTime(), r.close])));
  }

  for (const f of funds) {
    const bench = benchStocks.get(f.benchmark);
    if (!bench) continue;
    const dates = [...bench.keys()].sort((a, b) => a - b).filter((t) => t >= from.getTime() && t <= to.getTime());
    let nav = 40 + rnd() * 400;
    // Skill maps to a persistent annual alpha between roughly -3% and +7%.
    const annualAlpha = (f.skill - 0.6) * 0.24;
    const trackingVol = 0.045 + rnd() * 0.035;
    const rows: Array<{ fundId: string; date: Date; nav: number; provenance: Provenance }> = [];

    for (let i = 1; i < dates.length; i++) {
      const br = bench.get(dates[i])! / bench.get(dates[i - 1])! - 1;
      const dt = 1 / 252;
      const active = annualAlpha * dt + trackingVol * Math.sqrt(dt) * gauss(rnd);
      nav = Math.max(1, nav * (1 + br + active));
      rows.push({ fundId: f.id, date: new Date(dates[i]), nav: r4(nav), provenance: DEMO });
    }
    for (let i = 0; i < rows.length; i += 800) {
      await prisma.fundNav.createMany({ data: rows.slice(i, i + 800), skipDuplicates: true });
    }
  }
}

function r2(n: number) { return Math.round(n * 100) / 100; }
function r4(n: number) { return Math.round(n * 10000) / 10000; }

/** Remove every DEMO row. LIVE data is untouched — the two never interleave. */
export async function clearDemoData() {
  // The scrape audit trail for the demo source goes first: snapshots reference
  // artifacts, and a stale artifact hash would collide with the next run.
  await prisma.$transaction([
    prisma.alertEvent.deleteMany({}),
    prisma.dataQualityIssue.deleteMany({ where: { job: { provenance: DEMO } } }),
    prisma.scrapeError.deleteMany({ where: { job: { provenance: DEMO } } }),
    prisma.scrapeArtifact.deleteMany({ where: { source: { provenance: DEMO } } }),
    prisma.scrapeJob.deleteMany({ where: { provenance: DEMO } }),
    prisma.unresolvedSecurity.deleteMany({}),
  ]);
  await prisma.$transaction([
    prisma.signalHistory.deleteMany({ where: { signal: { provenance: DEMO } } }),
    prisma.signal.deleteMany({ where: { provenance: DEMO } }),
    prisma.stockMonthlyStat.deleteMany({ where: { provenance: DEMO } }),
    prisma.sectorAggregate.deleteMany({ where: { provenance: DEMO } }),
    prisma.sectorExposure.deleteMany({ where: { provenance: DEMO } }),
    prisma.managerTransaction.deleteMany({ where: { provenance: DEMO } }),
    prisma.fundTransaction.deleteMany({ where: { provenance: DEMO } }),
    prisma.fundHolding.deleteMany({ where: { provenance: DEMO } }),
    prisma.monthlyPortfolioSnapshot.deleteMany({ where: { provenance: DEMO } }),
    prisma.managerDna.deleteMany({ where: { provenance: DEMO } }),
    prisma.fundQualityScore.deleteMany({ where: { provenance: DEMO } }),
    prisma.fundPerformance.deleteMany({ where: { provenance: DEMO } }),
    prisma.fundNav.deleteMany({ where: { provenance: DEMO } }),
    prisma.managerTenure.deleteMany({ where: { manager: { provenance: DEMO } } }),
    prisma.fundManager.deleteMany({ where: { provenance: DEMO } }),
    prisma.fund.deleteMany({ where: { provenance: DEMO } }),
    prisma.fundHouse.deleteMany({ where: { provenance: DEMO } }),
    prisma.stockPrice.deleteMany({ where: { provenance: DEMO } }),
    prisma.stockAlias.deleteMany({ where: { stock: { provenance: DEMO } } }),
    prisma.stock.deleteMany({ where: { provenance: DEMO } }),
  ]);
}
