import { Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { FUND_QUALITY_WEIGHTS, blend, type ScoreBreakdown } from "@/lib/config/scoring";
import { clamp, ramp } from "@/lib/util/num";

/**
 * FUND QUALITY SCORE (spec §5)
 *
 * Deliberately NOT a 1-year return ranking. The blend rewards durable
 * risk-adjusted skill and portfolio construction, and is fully transparent:
 * every component and its contribution is persisted and rendered in the UI.
 *
 * A fund with missing inputs (e.g. a 2-year-old scheme with no 5Y alpha) is
 * scored on what exists, with the weight renormalized and the confidence
 * lowered — never imputed, never silently zeroed.
 */

export type FundQualityInputs = {
  alpha3y: number | null;
  alpha5y: number | null;
  downsideCapture: number | null;
  /** Standard deviation of monthly excess returns; lower = more consistent. */
  excessReturnStdev: number | null;
  rollingWinRate: number | null;
  /** Portfolio-derived: active share proxy + concentration discipline. */
  portfolioQuality: number | null;
  return1y: number | null;
  benchmark1y: number | null;
};

export function scoreFundQuality(inputs: FundQualityInputs): ScoreBreakdown {
  const components = [
    {
      key: "alpha3y",
      label: "3Y alpha vs benchmark",
      value: inputs.alpha3y === null ? null : ramp(inputs.alpha3y, -6, 10),
      detail: inputs.alpha3y === null ? undefined : `${inputs.alpha3y >= 0 ? "+" : ""}${inputs.alpha3y.toFixed(2)}% annualised over 3Y`,
    },
    {
      key: "alpha5y",
      label: "5Y alpha vs benchmark",
      value: inputs.alpha5y === null ? null : ramp(inputs.alpha5y, -5, 9),
      detail: inputs.alpha5y === null ? undefined : `${inputs.alpha5y >= 0 ? "+" : ""}${inputs.alpha5y.toFixed(2)}% annualised over 5Y`,
    },
    {
      key: "downsideProtection",
      // Downside capture of 80 is excellent, 120 is poor. Inverted ramp.
      label: "Downside protection",
      value: inputs.downsideCapture === null ? null : clamp(100 - ramp(inputs.downsideCapture, 70, 120)),
      detail: inputs.downsideCapture === null ? undefined : `captures ${inputs.downsideCapture.toFixed(0)}% of market drawdowns`,
    },
    {
      key: "consistency",
      label: "Consistency of excess returns",
      value: inputs.excessReturnStdev === null ? null : clamp(100 - ramp(inputs.excessReturnStdev, 1.5, 8)),
      detail: inputs.excessReturnStdev === null ? undefined : `${inputs.excessReturnStdev.toFixed(2)}% monthly tracking dispersion`,
    },
    {
      key: "rollingReturnSuccess",
      label: "Rolling 3Y win rate",
      value: inputs.rollingWinRate === null ? null : clamp(inputs.rollingWinRate),
      detail: inputs.rollingWinRate === null ? undefined : `beat benchmark in ${inputs.rollingWinRate.toFixed(0)}% of rolling 3Y windows`,
    },
    {
      key: "portfolioQuality",
      label: "Portfolio quality / active share",
      value: inputs.portfolioQuality,
      detail: inputs.portfolioQuality === null ? undefined : `construction score ${inputs.portfolioQuality.toFixed(0)}/100`,
    },
    {
      key: "recentMomentum",
      label: "Recent 1Y momentum",
      value:
        inputs.return1y === null || inputs.benchmark1y === null
          ? null
          : ramp(inputs.return1y - inputs.benchmark1y, -10, 15),
      detail:
        inputs.return1y === null || inputs.benchmark1y === null
          ? undefined
          : `${(inputs.return1y - inputs.benchmark1y).toFixed(1)}% vs benchmark over 1Y`,
    },
  ];

  return blend(components, FUND_QUALITY_WEIGHTS);
}

/**
 * Portfolio-quality proxy derived from the holdings themselves:
 *  - concentration discipline (top-10 weight in a sensible band)
 *  - genuine active positioning (not a closet index)
 *  - avoidance of an unmanageable long tail of sub-30bps stubs
 */
export async function portfolioQualityScore(
  fundId: string,
  periodEnd: Date,
  provenance: Provenance,
): Promise<number | null> {
  const snapshot = await prisma.monthlyPortfolioSnapshot.findFirst({
    where: { fundId, periodEnd: { lte: periodEnd }, isCurrent: true, validated: true, provenance },
    orderBy: { periodEnd: "desc" },
    include: { holdings: { where: { assetType: "EQUITY" }, orderBy: { portfolioWeight: "desc" } } },
  });
  if (!snapshot || snapshot.holdings.length < 5) return null;

  const weights = snapshot.holdings.map((h) => h.portfolioWeight);
  const equityTotal = weights.reduce((a, b) => a + b, 0);
  if (equityTotal <= 0) return null;

  const top10 = weights.slice(0, 10).reduce((a, b) => a + b, 0);
  // Concentration is good in moderation: 35-55% top-10 is conviction; 20% is a
  // closet index, 75% is single-name risk. Score peaks in the middle.
  const concentrationScore = 100 - Math.min(100, Math.abs(top10 - 45) * 2.6);

  const tail = weights.filter((w) => w < 0.3).length;
  const tailScore = clamp(100 - ramp(tail / weights.length, 0.1, 0.5));

  // Herfindahl as an active-positioning proxy; a flat portfolio looks passive.
  const hhi = weights.reduce((a, w) => a + (w / equityTotal) ** 2, 0);
  const activeScore = ramp(hhi, 0.015, 0.09);

  return clamp(0.45 * concentrationScore + 0.2 * tailScore + 0.35 * activeScore);
}

/** Monthly excess-return dispersion, the "consistency" input. */
export async function excessReturnDispersion(
  fundId: string,
  asOf: Date,
  provenance: Provenance,
): Promise<number | null> {
  const navs = await prisma.fundNav.findMany({
    where: { fundId, provenance, date: { lte: asOf } },
    orderBy: { date: "asc" },
    select: { date: true, nav: true },
  });
  if (navs.length < 400) return null;

  // Month-end sampling.
  const monthly: Array<{ key: string; nav: number }> = [];
  for (const n of navs) {
    const key = `${n.date.getUTCFullYear()}-${n.date.getUTCMonth()}`;
    const last = monthly[monthly.length - 1];
    if (last && last.key === key) last.nav = n.nav;
    else monthly.push({ key, nav: n.nav });
  }
  const rets: number[] = [];
  for (let i = 1; i < monthly.length; i++) rets.push((monthly[i].nav / monthly[i - 1].nav - 1) * 100);
  if (rets.length < 24) return null;

  const m = rets.reduce((a, b) => a + b, 0) / rets.length;
  return Math.sqrt(rets.reduce((a, b) => a + (b - m) ** 2, 0) / (rets.length - 1));
}

export async function computeAndStoreFundQuality(
  fundId: string,
  asOf: Date,
  provenance: Provenance,
): Promise<{ score: number; breakdown: ScoreBreakdown } | null> {
  const perf = await prisma.fundPerformance.findFirst({
    where: { fundId, asOf: { lte: asOf }, provenance },
    orderBy: { asOf: "desc" },
  });

  const [pq, dispersion] = await Promise.all([
    portfolioQualityScore(fundId, asOf, provenance),
    excessReturnDispersion(fundId, asOf, provenance),
  ]);

  const breakdown = scoreFundQuality({
    alpha3y: perf?.alpha3y ?? null,
    alpha5y: perf?.alpha5y ?? null,
    downsideCapture: perf?.downsideCapture ?? null,
    excessReturnStdev: dispersion,
    rollingWinRate: perf?.rollingWinRate ?? null,
    portfolioQuality: pq,
    return1y: perf?.return1y ?? null,
    benchmark1y: perf?.return1y != null && perf?.alpha1y != null ? perf.return1y - perf.alpha1y : null,
  });

  if (!breakdown.components.length) return null;

  await prisma.fundQualityScore.upsert({
    where: { fundId_asOf: { fundId, asOf } },
    create: {
      fundId, asOf, provenance,
      score: breakdown.total,
      alpha3yScore: componentValue(breakdown, "alpha3y"),
      alpha5yScore: componentValue(breakdown, "alpha5y"),
      downsideScore: componentValue(breakdown, "downsideProtection"),
      consistencyScore: componentValue(breakdown, "consistency"),
      rollingScore: componentValue(breakdown, "rollingReturnSuccess"),
      portfolioQualityScore: componentValue(breakdown, "portfolioQuality"),
      momentumScore: componentValue(breakdown, "recentMomentum"),
      weights: FUND_QUALITY_WEIGHTS as unknown as object,
      missingInputs: (breakdown.missing ?? []) as unknown as object,
      confidence: breakdown.confidence,
    },
    update: {
      score: breakdown.total,
      alpha3yScore: componentValue(breakdown, "alpha3y"),
      alpha5yScore: componentValue(breakdown, "alpha5y"),
      downsideScore: componentValue(breakdown, "downsideProtection"),
      consistencyScore: componentValue(breakdown, "consistency"),
      rollingScore: componentValue(breakdown, "rollingReturnSuccess"),
      portfolioQualityScore: componentValue(breakdown, "portfolioQuality"),
      momentumScore: componentValue(breakdown, "recentMomentum"),
      missingInputs: (breakdown.missing ?? []) as unknown as object,
      confidence: breakdown.confidence,
    },
  });

  return { score: breakdown.total, breakdown };
}

function componentValue(b: ScoreBreakdown, key: string): number | null {
  return b.components.find((c) => c.key === key)?.value ?? null;
}
