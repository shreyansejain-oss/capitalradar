import { cache } from "react";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";

/** Data access for the stock universe screen and the stock intelligence page. */

export const getStockScreen = cache(async (periodEnd: Date) => {
  const provenance = activeProvenance();
  const rows = await prisma.stockMonthlyStat.findMany({
    where: { provenance, periodEnd },
    include: {
      stock: {
        select: { id: true, name: true, nseSymbol: true, slug: true, marketCapCr: true, marketCapBand: true, sector: { select: { name: true } } },
      },
    },
  });

  // 3M / 6M trend of the aggregate weight, for the sparkline columns.
  const stockIds = rows.map((r) => r.stockId);
  const history = await prisma.stockMonthlyStat.findMany({
    where: { provenance, stockId: { in: stockIds }, periodEnd: { lte: periodEnd } },
    orderBy: { periodEnd: "desc" },
    select: { stockId: true, periodEnd: true, aggregateWeightChangeBps: true, accumulationScore: true },
  });
  const byStock = new Map<string, Array<{ periodEnd: Date; bps: number; score: number | null }>>();
  for (const h of history) {
    const arr = byStock.get(h.stockId) ?? [];
    if (arr.length < 12) arr.push({ periodEnd: h.periodEnd, bps: h.aggregateWeightChangeBps, score: h.accumulationScore });
    byStock.set(h.stockId, arr);
  }

  return rows.map((r) => {
    const hist = byStock.get(r.stockId) ?? [];
    const trend = (n: number) => hist.slice(0, n).reduce((a, h) => a + h.bps, 0);
    return {
      id: r.stockId,
      symbol: r.stock.nseSymbol ?? r.stock.name,
      name: r.stock.name,
      slug: r.stock.slug,
      sector: r.stock.sector?.name ?? null,
      band: r.stock.marketCapBand,
      marketCapCr: r.stock.marketCapCr,
      owners: r.owners,
      buyers: r.buyers,
      sellers: r.sellers,
      initiations: r.initiations,
      exits: r.exits,
      netBuyers: r.netBuyers,
      weightChangeBps: r.aggregateWeightChangeBps,
      aggregateWeight: r.aggregateWeight,
      ownershipBreadth: r.ownershipBreadth,
      accumulationScore: r.accumulationScore,
      consensusScore: r.consensusScore,
      smartMoneyScore: r.smartMoneyScore,
      crowdingScore: r.crowdingScore,
      disagreementScore: r.disagreementScore,
      earlySignalScore: r.earlySignalScore,
      streak: r.consecutiveAccumulationMonths,
      stage: r.stage as string | null,
      trend3m: trend(3),
      trend6m: trend(6),
      spark: hist.slice(0, 12).reverse().map((h) => ({ v: h.score ?? 0 })),
    };
  });
});

export type ScreenRow = Awaited<ReturnType<typeof getStockScreen>>[number];

export const getStockBySlug = cache(async (slug: string) => {
  return prisma.stock.findFirst({
    where: { slug, provenance: activeProvenance() },
    include: { sector: true },
  });
});

export const getStockHistory = cache(async (stockId: string, months = 24) => {
  const provenance = activeProvenance();
  const stats = await prisma.stockMonthlyStat.findMany({
    where: { stockId, provenance },
    orderBy: { periodEnd: "asc" },
    take: months,
  });
  const prices = await prisma.stockPrice.findMany({
    where: { stockId, provenance },
    orderBy: { date: "asc" },
    select: { date: true, close: true },
  });
  const priceByMonth = new Map<string, number>();
  for (const p of prices) priceByMonth.set(`${p.date.getUTCFullYear()}-${p.date.getUTCMonth()}`, p.close);

  return stats.map((s) => ({
    period: s.periodEnd.toISOString().slice(0, 10),
    owners: s.owners,
    buyers: s.buyers,
    sellers: s.sellers,
    initiations: s.initiations,
    exits: s.exits,
    aggregateWeight: Number((s.aggregateWeight ?? 0).toFixed(3)),
    weightChangeBps: Math.round(s.aggregateWeightChangeBps),
    accumulationScore: s.accumulationScore === null ? 0 : Math.round(s.accumulationScore),
    price: priceByMonth.get(`${s.periodEnd.getUTCFullYear()}-${s.periodEnd.getUTCMonth()}`) ?? 0,
  }));
});

/** WHO IS BUYING (spec §14): every fund that moved this name this month. */
export const getStockActivity = cache(async (stockId: string, periodEnd: Date) => {
  const provenance = activeProvenance();
  const txs = await prisma.fundTransaction.findMany({
    where: { stockId, periodEnd, provenance },
    include: {
      fund: {
        select: {
          id: true, name: true, shortName: true, category: true, aumCr: true,
          house: { select: { shortName: true } },
          qualityScores: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1, select: { score: true } },
        },
      },
    },
  });

  const shaped = txs.map((t) => ({
    fundId: t.fundId,
    fundName: t.fund.name,
    shortName: t.fund.shortName,
    house: t.fund.house.shortName,
    category: t.fund.category,
    aumCr: t.fund.aumCr,
    quality: t.fund.qualityScores[0]?.score ?? null,
    status: t.status as string,
    previousWeight: t.previousWeight,
    currentWeight: t.currentWeight,
    weightChangeBps: t.weightChangeBps,
    estimatedFlowCr: t.estimatedFlowCr,
  }));

  return {
    buyers: shaped.filter((s) => s.status === "ADDED" || s.status === "INITIATED").sort((a, b) => b.weightChangeBps - a.weightChangeBps),
    sellers: shaped.filter((s) => s.status === "REDUCED" || s.status === "EXITED").sort((a, b) => a.weightChangeBps - b.weightChangeBps),
  };
});

/** Every fund currently holding it, largest position first. */
export const getTopHolders = cache(async (stockId: string, periodEnd: Date, limit = 15) => {
  const holdings = await prisma.fundHolding.findMany({
    where: { stockId, snapshotDate: periodEnd, provenance: activeProvenance() },
    orderBy: { portfolioWeight: "desc" },
    take: limit,
    include: { fund: { select: { id: true, name: true, shortName: true, category: true, aumCr: true, house: { select: { shortName: true } } } } },
  });
  return holdings.map((h) => ({
    fundId: h.fundId,
    fundName: h.fund.name,
    shortName: h.fund.shortName,
    house: h.fund.house.shortName,
    category: h.fund.category,
    weight: h.portfolioWeight,
    previousWeight: h.previousWeight,
    weightChange: h.weightChange,
    marketValueCr: h.marketValueCr,
    status: h.positionStatus as string | null,
  }));
});

export const getStockStat = cache(async (stockId: string, periodEnd: Date) => {
  return prisma.stockMonthlyStat.findUnique({ where: { stockId_periodEnd: { stockId, periodEnd } } });
});

export const getStockSignals = cache(async (stockId: string, periodEnd: Date) => {
  return prisma.signal.findMany({ where: { stockId, periodEnd, provenance: activeProvenance() }, orderBy: { score: "desc" } });
});

export const getSectorPeers = cache(async (sectorId: string | null, periodEnd: Date, excludeStockId: string, limit = 8) => {
  if (!sectorId) return [];
  const rows = await prisma.stockMonthlyStat.findMany({
    where: { periodEnd, provenance: activeProvenance(), stockId: { not: excludeStockId }, stock: { sectorId } },
    orderBy: { aggregateWeightChangeBps: "desc" },
    take: limit,
    include: { stock: { select: { name: true, nseSymbol: true, slug: true } } },
  });
  return rows.map((r) => ({
    symbol: r.stock.nseSymbol ?? r.stock.name,
    slug: r.stock.slug,
    owners: r.owners,
    weightChangeBps: r.aggregateWeightChangeBps,
    accumulationScore: r.accumulationScore,
  }));
});

export const getLatestPrice = cache(async (stockId: string) => {
  return prisma.stockPrice.findFirst({
    where: { stockId, provenance: activeProvenance() },
    orderBy: { date: "desc" },
  });
});
