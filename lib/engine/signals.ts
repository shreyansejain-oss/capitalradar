import { LifecycleStage, Provenance, SignalStrength, SignalType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { SIGNAL_THRESHOLDS } from "@/lib/config/scoring";

/**
 * SIGNAL GENERATION (spec §16, §41)
 *
 * A signal is never advice. It is a claim of the form "this is an interesting
 * pattern", plus the machine-checkable evidence that produced it. Every signal
 * stores an `evidence` array where each row is a FACT counted from the
 * database — the UI renders exactly these rows under "WHY?".
 */

export type Evidence = {
  label: string;
  value: string;
  /** Where the number came from, so a reader can audit it. */
  source: string;
};

function strengthFor(score: number): SignalStrength {
  if (score >= 85) return SignalStrength.EXTREME;
  if (score >= 72) return SignalStrength.HIGH;
  if (score >= 60) return SignalStrength.MODERATE;
  return SignalStrength.LOW;
}

export async function generateSignals(periodEnd: Date, provenance: Provenance) {
  const universeSize = await prisma.monthlyPortfolioSnapshot.count({
    where: { periodEnd, isCurrent: true, validated: true, provenance },
  });
  const stats = await prisma.stockMonthlyStat.findMany({
    where: { periodEnd, provenance },
    include: { stock: { select: { id: true, name: true, nseSymbol: true, slug: true } } },
  });
  if (!stats.length) return { signals: 0 };

  const period = periodEnd.toISOString().slice(0, 10);
  const T = SIGNAL_THRESHOLDS;
  const created: Array<{ stockId: string; type: SignalType; score: number; strength: SignalStrength; headline: string; evidence: Evidence[] }> = [];

  for (const s of stats) {
    const sym = s.stock.nseSymbol ?? s.stock.name;
    const baseEvidence: Evidence[] = [
      { label: "Funds owning", value: `${s.owners}`, source: `FundHolding @ ${period}` },
      { label: "Funds increasing", value: `${s.buyers}`, source: `FundTransaction @ ${period}` },
      { label: "Funds reducing", value: `${s.sellers}`, source: `FundTransaction @ ${period}` },
      { label: "New initiations", value: `${s.initiations}`, source: `FundTransaction @ ${period}` },
      { label: "Full exits", value: `${s.exits}`, source: `FundTransaction @ ${period}` },
      {
        label: "Aggregate weight change",
        value: `${s.aggregateWeightChangeBps >= 0 ? "+" : ""}${Math.round(s.aggregateWeightChangeBps)} bps`,
        source: `StockMonthlyStat @ ${period}`,
      },
    ];

    if ((s.accumulationScore ?? 0) >= T.strongAccumulationScore && s.netBuyers > 0) {
      created.push({
        stockId: s.stockId,
        type: SignalType.STRONG_ACCUMULATION,
        score: s.accumulationScore!,
        strength: strengthFor(s.accumulationScore!),
        headline: `${sym}: ${s.buyers} funds increased exposure${s.initiations ? `, ${s.initiations} initiated` : ""}`,
        evidence: [
          ...baseEvidence,
          {
            label: "Consecutive accumulation months",
            value: `${s.consecutiveAccumulationMonths}`,
            source: `StockMonthlyStat history`,
          },
          { label: "Smart money score", value: `${Math.round(s.smartMoneyScore ?? 0)}/100`, source: "SMART MONEY CONVICTION model" },
        ],
      });
    }

    const distributionScore = distributionScoreOf(s.sellers, s.exits, s.aggregateWeightChangeBps, s.buyers, universeSize);
    if (distributionScore >= T.distributionScore && s.netBuyers < 0) {
      created.push({
        stockId: s.stockId,
        type: SignalType.DISTRIBUTION,
        score: distributionScore,
        strength: strengthFor(distributionScore),
        headline: `${sym}: ${s.sellers} funds reduced${s.exits ? `, ${s.exits} exited entirely` : ""}`,
        evidence: [
          ...baseEvidence,
          {
            label: "Consecutive distribution months",
            value: `${s.consecutiveDistributionMonths}`,
            source: "StockMonthlyStat history",
          },
        ],
      });
    }

    if (
      (s.earlySignalScore ?? 0) >= T.earlySignalScore &&
      s.stage !== LifecycleStage.CROWDED &&
      s.stage !== LifecycleStage.CONSENSUS
    ) {
      created.push({
        stockId: s.stockId,
        type: SignalType.EARLY_SIGNAL,
        score: s.earlySignalScore!,
        strength: strengthFor(s.earlySignalScore!),
        headline: `${sym}: institutional accumulation before consensus (${s.owners} owners, ${s.ownershipBreadth?.toFixed(0)}% of universe)`,
        evidence: [
          ...baseEvidence,
          { label: "Ownership breadth", value: `${s.ownershipBreadth?.toFixed(1)}% of the tracked universe`, source: `StockMonthlyStat @ ${period}` },
          { label: "Lifecycle stage", value: String(s.stage), source: "EARLY ACCUMULATION model" },
        ],
      });
    }

    if ((s.disagreementScore ?? 0) >= T.disagreementScore) {
      created.push({
        stockId: s.stockId,
        type: SignalType.DISAGREEMENT,
        score: s.disagreementScore!,
        strength: strengthFor(s.disagreementScore!),
        headline: `${sym}: ${s.buyers} funds buying against ${s.sellers} selling`,
        evidence: baseEvidence,
      });
    }

    if ((s.crowdingScore ?? 0) >= T.crowdingScore) {
      created.push({
        stockId: s.stockId,
        type: SignalType.CROWDING,
        score: s.crowdingScore!,
        strength: strengthFor(s.crowdingScore!),
        headline: `${sym}: held by ${s.owners} funds (${s.ownershipBreadth?.toFixed(0)}% of the universe) — a crowded position`,
        evidence: [
          ...baseEvidence,
          { label: "Average weight among owners", value: `${s.avgWeightAmongOwners?.toFixed(2)}%`, source: `StockMonthlyStat @ ${period}` },
        ],
      });
    }

    if (s.initiations >= 4) {
      created.push({
        stockId: s.stockId,
        type: SignalType.NEW_CONVICTION,
        score: Math.min(100, 55 + s.initiations * 6),
        strength: strengthFor(55 + s.initiations * 6),
        headline: `${sym}: ${s.initiations} funds opened brand-new positions this month`,
        evidence: baseEvidence,
      });
    }
  }

  // Idempotent replace for this month.
  await prisma.signal.deleteMany({ where: { periodEnd, provenance } });
  for (const c of created) {
    const signal = await prisma.signal.create({
      data: {
        stockId: c.stockId,
        periodEnd,
        type: c.type,
        strength: c.strength,
        score: c.score,
        headline: c.headline,
        evidence: c.evidence as unknown as object,
        provenance,
      },
    });
    await prisma.signalHistory.create({
      data: { signalId: signal.id, periodEnd, score: c.score, strength: c.strength },
    });
  }

  return { signals: created.length };
}

/**
 * Distribution is the mirror of accumulation, scored on the sell side.
 *
 * Every term is scaled against the size of the observable universe rather than
 * against fixed counts: "20 funds selling" means something very different in a
 * 25-fund universe than in a 200-fund one. Weight is on the universe-average
 * basis, so the ramp is tens of bps, not hundreds.
 */
export function distributionScoreOf(
  sellers: number,
  exits: number,
  weightChangeBps: number,
  buyers: number,
  universeSize = 60,
): number {
  const denom = Math.max(8, universeSize);
  const sellerTerm = Math.min(100, (sellers / (denom * 0.35)) * 100);
  const exitTerm = Math.min(100, (exits / Math.max(2, denom * 0.08)) * 100);
  const weightTerm = Math.min(100, (Math.max(0, -weightChangeBps) / 30) * 100);
  const dominanceTerm = sellers + buyers > 0 ? (sellers / (sellers + buyers)) * 100 : 0;
  return Math.round(0.28 * sellerTerm + 0.22 * exitTerm + 0.3 * weightTerm + 0.2 * dominanceTerm);
}
