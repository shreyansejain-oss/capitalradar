import { cache } from "react";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";

/**
 * Shared server-side data access.
 *
 * Every query filters on the ACTIVE provenance, so DEMO and LIVE records are
 * never returned together — the separation the spec requires is enforced here
 * rather than left to each page to remember.
 *
 * `cache()` dedupes identical reads within one server render pass.
 */

export const getLatestPeriod = cache(async () => {
  const provenance = activeProvenance();
  const snap = await prisma.monthlyPortfolioSnapshot.findFirst({
    where: { provenance, isCurrent: true, validated: true },
    orderBy: { periodEnd: "desc" },
    select: { periodEnd: true, ingestedAt: true },
  });
  if (!snap) return null;
  const latestIngest = await prisma.monthlyPortfolioSnapshot.aggregate({
    where: { provenance, periodEnd: snap.periodEnd },
    _max: { ingestedAt: true },
  });
  return { periodEnd: snap.periodEnd, updatedAt: latestIngest._max.ingestedAt ?? snap.ingestedAt };
});

export const getAvailablePeriods = cache(async (limit = 36) => {
  const provenance = activeProvenance();
  const rows = await prisma.monthlyPortfolioSnapshot.groupBy({
    by: ["periodEnd"],
    where: { provenance, isCurrent: true, validated: true },
    orderBy: { periodEnd: "desc" },
    take: limit,
  });
  return rows.map((r) => r.periodEnd);
});

/** Resolve a ?period=YYYY-MM-DD param to a real period, falling back to latest. */
export async function resolvePeriod(param?: string | null): Promise<Date | null> {
  const periods = await getAvailablePeriods();
  if (!periods.length) return null;
  if (param) {
    const wanted = new Date(`${param}T00:00:00.000Z`);
    const hit = periods.find((p) => p.getTime() === wanted.getTime());
    if (hit) return hit;
  }
  return periods[0];
}

export const getUniverseSize = cache(async (periodEnd: Date) => {
  return prisma.monthlyPortfolioSnapshot.count({
    where: { provenance: activeProvenance(), periodEnd, isCurrent: true, validated: true },
  });
});

/** Market Pulse: the 6 numbers that frame the month. */
export const getMarketPulse = cache(async (periodEnd: Date) => {
  const provenance = activeProvenance();

  const [funds, stats, txAgg, initiations, exits, newlyOwned, houses] = await Promise.all([
    prisma.monthlyPortfolioSnapshot.count({ where: { provenance, periodEnd, isCurrent: true, validated: true } }),
    prisma.stockMonthlyStat.aggregate({
      where: { provenance, periodEnd },
      _count: { _all: true },
      _sum: { aggregateWeightChangeBps: true },
    }),
    prisma.fundTransaction.groupBy({
      by: ["status"],
      where: { provenance, periodEnd },
      _count: { _all: true },
      _sum: { estimatedFlowCr: true },
    }),
    prisma.fundTransaction.count({ where: { provenance, periodEnd, status: "INITIATED" } }),
    prisma.fundTransaction.count({ where: { provenance, periodEnd, status: "EXITED" } }),
    prisma.stockMonthlyStat.count({ where: { provenance, periodEnd, initiations: { gte: 3 } } }),
    prisma.fundHouse.count({ where: { provenance } }),
  ]);

  const buyFlow = txAgg
    .filter((t) => t.status === "INITIATED" || t.status === "ADDED")
    .reduce((a, t) => a + (t._sum.estimatedFlowCr ?? 0), 0);
  const sellFlow = txAgg
    .filter((t) => t.status === "REDUCED" || t.status === "EXITED")
    .reduce((a, t) => a + (t._sum.estimatedFlowCr ?? 0), 0);

  return {
    fundsReporting: funds,
    houses,
    stocksTracked: stats._count._all,
    grossBuyCr: buyFlow,
    grossSellCr: Math.abs(sellFlow),
    netFlowCr: buyFlow + sellFlow,
    initiations,
    exits,
    newConvictionNames: newlyOwned,
  };
});

export function periodParam(d: Date): string {
  return d.toISOString().slice(0, 10);
}
