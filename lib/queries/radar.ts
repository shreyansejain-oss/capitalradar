import { cache } from "react";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";
import { distributionScoreOf } from "@/lib/engine/signals";

/** Data for the RADAR homepage: this month's biggest moves. */

export type RadarCard = {
  stockId: string;
  name: string;
  symbol: string;
  slug: string;
  sector: string | null;
  score: number;
  owners: number;
  buyers: number;
  sellers: number;
  initiations: number;
  exits: number;
  weightChangeBps: number;
  consecutiveMonths: number;
  stage: string | null;
  smartMoney: number | null;
  crowding: number | null;
  ownershipBreadth: number | null;
  headline?: string;
};

function toCard(
  s: {
    stockId: string; owners: number; buyers: number; sellers: number; initiations: number; exits: number;
    aggregateWeightChangeBps: number; consecutiveAccumulationMonths: number; consecutiveDistributionMonths: number;
    stage: string | null; smartMoneyScore: number | null; crowdingScore: number | null; ownershipBreadth: number | null;
    stock: { name: string; nseSymbol: string | null; slug: string; sector: { name: string } | null };
  },
  score: number,
  useDistributionStreak = false,
): RadarCard {
  return {
    stockId: s.stockId,
    name: s.stock.name,
    symbol: s.stock.nseSymbol ?? s.stock.name,
    slug: s.stock.slug,
    sector: s.stock.sector?.name ?? null,
    score,
    owners: s.owners,
    buyers: s.buyers,
    sellers: s.sellers,
    initiations: s.initiations,
    exits: s.exits,
    weightChangeBps: s.aggregateWeightChangeBps,
    consecutiveMonths: useDistributionStreak ? s.consecutiveDistributionMonths : s.consecutiveAccumulationMonths,
    stage: s.stage,
    smartMoney: s.smartMoneyScore,
    crowding: s.crowdingScore,
    ownershipBreadth: s.ownershipBreadth,
  };
}

const INCLUDE = {
  stock: { select: { name: true, nseSymbol: true, slug: true, sector: { select: { name: true } } } },
} as const;

export const getTopAccumulation = cache(async (periodEnd: Date, limit = 6) => {
  const rows = await prisma.stockMonthlyStat.findMany({
    where: { provenance: activeProvenance(), periodEnd, netBuyers: { gt: 0 }, accumulationScore: { not: null } },
    orderBy: { accumulationScore: "desc" },
    take: limit,
    include: INCLUDE,
  });
  return rows.map((r) => toCard(r, r.accumulationScore ?? 0));
});

export const getTopDistribution = cache(async (periodEnd: Date, limit = 6) => {
  const universeSize = await prisma.monthlyPortfolioSnapshot.count({
    where: { provenance: activeProvenance(), periodEnd, isCurrent: true, validated: true },
  });
  const found = await prisma.stockMonthlyStat.findMany({
    where: { provenance: activeProvenance(), periodEnd, netBuyers: { lt: 0 } },
    orderBy: { aggregateWeightChangeBps: "asc" },
    take: limit,
    include: INCLUDE,
  });
  const rows = found.map((r) => ({ ...r, universeSizeHint: universeSize }));
  return rows.map((r) =>
    toCard(r, distributionScoreOf(r.sellers, r.exits, r.aggregateWeightChangeBps, r.buyers, r.universeSizeHint), true),
  );
});

export const getEarlySignals = cache(async (periodEnd: Date, limit = 6) => {
  const rows = await prisma.stockMonthlyStat.findMany({
    where: {
      provenance: activeProvenance(),
      periodEnd,
      earlySignalScore: { not: null },
      stage: { in: ["EARLY_ACCUMULATION", "ACCELERATING_CONVICTION", "DISCOVERY"] },
    },
    orderBy: { earlySignalScore: "desc" },
    take: limit,
    include: INCLUDE,
  });
  return rows.map((r) => toCard(r, r.earlySignalScore ?? 0));
});

export const getDisagreements = cache(async (periodEnd: Date, limit = 6) => {
  const rows = await prisma.stockMonthlyStat.findMany({
    where: { provenance: activeProvenance(), periodEnd, disagreementScore: { gt: 0 } },
    orderBy: { disagreementScore: "desc" },
    take: limit,
    include: INCLUDE,
  });
  return rows.map((r) => toCard(r, r.disagreementScore ?? 0));
});

export const getSectorRotation = cache(async (periodEnd: Date, limit = 10) => {
  return prisma.sectorAggregate.findMany({
    where: { provenance: activeProvenance(), periodEnd },
    orderBy: { momentumScore: "desc" },
    take: limit,
    include: { sector: { select: { name: true, macroGroup: true } } },
  });
});

export const getTopSignals = cache(async (periodEnd: Date, limit = 10) => {
  return prisma.signal.findMany({
    where: { provenance: activeProvenance(), periodEnd, active: true },
    orderBy: { score: "desc" },
    take: limit,
    include: { stock: { select: { name: true, nseSymbol: true, slug: true } } },
  });
});
