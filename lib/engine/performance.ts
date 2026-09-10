import { Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { mean, stdev } from "@/lib/util/num";

/**
 * Fund performance metrics computed from the NAV series (AMFI) against a
 * benchmark index series.
 *
 * Benchmarks are stored as StockPrice rows against non-listed Stock entities
 * (NIFTY50, NIFTYMIDCAP150, NIFTYSMALLCAP250). Reusing the price tables means
 * the backtester and the alpha calculation read from exactly the same series —
 * there is no second, divergent source of "what the market did".
 */

export const BENCHMARK_SYMBOLS = {
  NIFTY50: "NIFTY50",
  NIFTY_MIDCAP_150: "NIFTYMIDCAP150",
  NIFTY_SMALLCAP_250: "NIFTYSMALLCAP250",
  NIFTY500: "NIFTY500",
} as const;

const TRADING_DAYS = 252;
const RISK_FREE_ANNUAL = 0.065; // India 10Y-ish; configurable per deployment.

export type Series = Array<{ date: Date; value: number }>;

export async function fundNavSeries(fundId: string, provenance: Provenance): Promise<Series> {
  const rows = await prisma.fundNav.findMany({
    where: { fundId, provenance },
    orderBy: { date: "asc" },
    select: { date: true, nav: true },
  });
  return rows.map((r) => ({ date: r.date, value: r.nav }));
}

export async function benchmarkSeries(symbol: string, provenance: Provenance): Promise<Series> {
  const stock = await prisma.stock.findFirst({ where: { nseSymbol: symbol } });
  if (!stock) return [];
  const rows = await prisma.stockPrice.findMany({
    where: { stockId: stock.id, provenance },
    orderBy: { date: "asc" },
    select: { date: true, close: true },
  });
  return rows.map((r) => ({ date: r.date, value: r.close }));
}

export function cagr(series: Series, years: number): number | null {
  if (series.length < 2) return null;
  const end = series[series.length - 1];
  const targetDate = new Date(end.date.getTime() - years * 365.25 * 86400000);
  const start = nearestOnOrAfter(series, targetDate);
  if (!start || start.date >= end.date) return null;
  const elapsedYears = (end.date.getTime() - start.date.getTime()) / (365.25 * 86400000);
  if (elapsedYears < years * 0.75) return null; // insufficient history
  return (Math.pow(end.value / start.value, 1 / elapsedYears) - 1) * 100;
}

function nearestOnOrAfter(series: Series, date: Date) {
  for (const p of series) if (p.date >= date) return p;
  return null;
}

/** Align two series on common dates, then compute daily log-ish returns. */
export function alignedReturns(a: Series, b: Series): { ra: number[]; rb: number[]; dates: Date[] } {
  const bMap = new Map(b.map((p) => [p.date.getTime(), p.value]));
  const common = a.filter((p) => bMap.has(p.date.getTime()));
  const ra: number[] = [];
  const rb: number[] = [];
  const dates: Date[] = [];
  for (let i = 1; i < common.length; i++) {
    const prevA = common[i - 1].value;
    const curA = common[i].value;
    const prevB = bMap.get(common[i - 1].date.getTime())!;
    const curB = bMap.get(common[i].date.getTime())!;
    if (prevA <= 0 || prevB <= 0) continue;
    ra.push(curA / prevA - 1);
    rb.push(curB / prevB - 1);
    dates.push(common[i].date);
  }
  return { ra, rb, dates };
}

export function annualizedVol(returns: number[]): number | null {
  if (returns.length < 30) return null;
  return stdev(returns) * Math.sqrt(TRADING_DAYS) * 100;
}

export function sharpeRatio(returns: number[]): number | null {
  if (returns.length < 30) return null;
  const sd = stdev(returns);
  if (sd === 0) return null;
  const excess = mean(returns) - RISK_FREE_ANNUAL / TRADING_DAYS;
  return (excess / sd) * Math.sqrt(TRADING_DAYS);
}

export function sortinoRatio(returns: number[]): number | null {
  if (returns.length < 30) return null;
  const rfDaily = RISK_FREE_ANNUAL / TRADING_DAYS;
  const downside = returns.filter((r) => r < rfDaily).map((r) => (r - rfDaily) ** 2);
  if (!downside.length) return null;
  const dd = Math.sqrt(downside.reduce((a, b) => a + b, 0) / returns.length);
  if (dd === 0) return null;
  return ((mean(returns) - rfDaily) / dd) * Math.sqrt(TRADING_DAYS);
}

export function beta(ra: number[], rb: number[]): number | null {
  if (ra.length < 30) return null;
  const mb = mean(rb);
  const ma = mean(ra);
  let cov = 0;
  let varb = 0;
  for (let i = 0; i < ra.length; i++) {
    cov += (ra[i] - ma) * (rb[i] - mb);
    varb += (rb[i] - mb) ** 2;
  }
  if (varb === 0) return null;
  return cov / varb;
}

export function maxDrawdown(series: Series): number | null {
  if (series.length < 2) return null;
  let peak = series[0].value;
  let worst = 0;
  for (const p of series) {
    if (p.value > peak) peak = p.value;
    const dd = (p.value / peak - 1) * 100;
    if (dd < worst) worst = dd;
  }
  return worst;
}

/**
 * Downside capture: the fund's average return on days the benchmark fell,
 * divided by the benchmark's average return on those days. Below 100 means the
 * fund lost less than the market when the market fell.
 */
export function downsideCapture(ra: number[], rb: number[]): number | null {
  const downA: number[] = [];
  const downB: number[] = [];
  for (let i = 0; i < rb.length; i++) {
    if (rb[i] < 0) {
      downA.push(ra[i]);
      downB.push(rb[i]);
    }
  }
  if (downB.length < 20) return null;
  const mb = mean(downB);
  if (mb === 0) return null;
  return (mean(downA) / mb) * 100;
}

/** Fraction of rolling windows in which the fund beat the benchmark. */
export function rollingWinRate(fund: Series, bench: Series, windowYears: number): number | null {
  const bMap = new Map(bench.map((p) => [p.date.getTime(), p.value]));
  const common = fund.filter((p) => bMap.has(p.date.getTime()));
  if (common.length < TRADING_DAYS * (windowYears + 0.5)) return null;
  const window = Math.round(TRADING_DAYS * windowYears);
  let wins = 0;
  let total = 0;
  for (let i = window; i < common.length; i += 5) {
    const f = common[i].value / common[i - window].value;
    const b = bMap.get(common[i].date.getTime())! / bMap.get(common[i - window].date.getTime())!;
    total++;
    if (f > b) wins++;
  }
  return total ? (wins / total) * 100 : null;
}

export type PerformanceMetrics = {
  return1y: number | null; return3y: number | null; return5y: number | null;
  alpha1y: number | null; alpha3y: number | null; alpha5y: number | null;
  beta: number | null; stdDev: number | null; sharpe: number | null; sortino: number | null;
  maxDrawdown: number | null; downsideCapture: number | null; rollingWinRate: number | null;
};

export async function computeFundPerformance(
  fundId: string,
  asOf: Date,
  opts: { provenance?: Provenance; benchmarkSymbol?: string } = {},
): Promise<PerformanceMetrics | null> {
  const provenance = opts.provenance ?? Provenance.LIVE;
  const nav = (await fundNavSeries(fundId, provenance)).filter((p) => p.date <= asOf);
  if (nav.length < 60) return null;

  const symbol = opts.benchmarkSymbol ?? BENCHMARK_SYMBOLS.NIFTY500;
  const bench = (await benchmarkSeries(symbol, provenance)).filter((p) => p.date <= asOf);

  const f1 = cagr(nav, 1), f3 = cagr(nav, 3), f5 = cagr(nav, 5);
  const b1 = bench.length ? cagr(bench, 1) : null;
  const b3 = bench.length ? cagr(bench, 3) : null;
  const b5 = bench.length ? cagr(bench, 5) : null;

  const { ra, rb } = bench.length ? alignedReturns(nav, bench) : { ra: [], rb: [] };

  return {
    return1y: f1, return3y: f3, return5y: f5,
    alpha1y: f1 !== null && b1 !== null ? f1 - b1 : null,
    alpha3y: f3 !== null && b3 !== null ? f3 - b3 : null,
    alpha5y: f5 !== null && b5 !== null ? f5 - b5 : null,
    beta: ra.length ? beta(ra, rb) : null,
    stdDev: annualizedVol(nav.length > 1 ? toReturns(nav) : []),
    sharpe: sharpeRatio(toReturns(nav)),
    sortino: sortinoRatio(toReturns(nav)),
    maxDrawdown: maxDrawdown(nav),
    downsideCapture: ra.length ? downsideCapture(ra, rb) : null,
    rollingWinRate: bench.length ? rollingWinRate(nav, bench, 3) : null,
  };
}

export function toReturns(series: Series): number[] {
  const out: number[] = [];
  for (let i = 1; i < series.length; i++) {
    if (series[i - 1].value > 0) out.push(series[i].value / series[i - 1].value - 1);
  }
  return out;
}

export async function persistFundPerformance(fundId: string, asOf: Date, provenance: Provenance) {
  const m = await computeFundPerformance(fundId, asOf, { provenance });
  if (!m) return null;
  return prisma.fundPerformance.upsert({
    where: { fundId_asOf: { fundId, asOf } },
    create: { fundId, asOf, provenance, ...m },
    update: { ...m },
  });
}
