import { cache } from "react";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";

export const getSectorTable = cache(async (periodEnd: Date) => {
  const provenance = activeProvenance();
  const rows = await prisma.sectorAggregate.findMany({
    where: { periodEnd, provenance },
    orderBy: { momentumScore: "desc" },
    include: { sector: { select: { id: true, name: true, macroGroup: true } } },
  });
  const holdingCounts = await prisma.stockMonthlyStat.groupBy({
    by: ["stockId"],
    where: { periodEnd, provenance },
  });
  void holdingCounts;
  return rows.map((r) => ({
    id: r.sectorId,
    name: r.sector.name,
    macroGroup: r.sector.macroGroup,
    aggregateWeight: r.aggregateWeight,
    weightChangeBps: r.weightChangeBps,
    fundsBuying: r.fundsBuying,
    fundsSelling: r.fundsSelling,
    netFundCount: r.netFundCount,
    estimatedNetFlowCr: r.estimatedNetFlowCr,
    trend3mBps: r.trend3mBps,
    trend6mBps: r.trend6mBps,
    trend12mBps: r.trend12mBps,
    momentumScore: r.momentumScore,
  }));
});

export const getSectorDetail = cache(async (sectorId: string, periodEnd: Date) => {
  const provenance = activeProvenance();
  const [sector, aggregate, history, stocks] = await Promise.all([
    prisma.sector.findUnique({ where: { id: sectorId } }),
    prisma.sectorAggregate.findUnique({ where: { sectorId_periodEnd: { sectorId, periodEnd } } }),
    prisma.sectorAggregate.findMany({
      where: { sectorId, provenance },
      orderBy: { periodEnd: "asc" },
      select: { periodEnd: true, aggregateWeight: true, weightChangeBps: true, momentumScore: true, fundsBuying: true, fundsSelling: true },
    }),
    prisma.stockMonthlyStat.findMany({
      where: { periodEnd, provenance, stock: { sectorId } },
      orderBy: { aggregateWeightChangeBps: "desc" },
      include: { stock: { select: { name: true, nseSymbol: true, slug: true, marketCapBand: true } } },
    }),
  ]);
  if (!sector) return null;

  return {
    sector,
    aggregate,
    history: history.map((h) => ({
      period: h.periodEnd.toISOString().slice(0, 10),
      aggregateWeight: Number(h.aggregateWeight.toFixed(3)),
      weightChangeBps: Math.round(h.weightChangeBps),
      accumulationScore: Math.round(h.momentumScore ?? 0),
      buyers: h.fundsBuying,
      sellers: h.fundsSelling,
    })),
    drivers: stocks.map((s) => ({
      symbol: s.stock.nseSymbol ?? s.stock.name,
      name: s.stock.name,
      slug: s.stock.slug,
      band: s.stock.marketCapBand,
      owners: s.owners,
      buyers: s.buyers,
      sellers: s.sellers,
      initiations: s.initiations,
      exits: s.exits,
      weightChangeBps: s.aggregateWeightChangeBps,
      accumulationScore: s.accumulationScore,
      stage: s.stage as string | null,
    })),
  };
});

/**
 * DISAGREEMENT (spec §11): names where sophisticated funds are taking opposing
 * positions in the same month. The dimensions below are FACTS about the two
 * camps — never a narrative about why they disagree.
 */
export const getDisagreementTable = cache(async (periodEnd: Date) => {
  const provenance = activeProvenance();
  const rows = await prisma.stockMonthlyStat.findMany({
    where: { periodEnd, provenance, disagreementScore: { gt: 25 } },
    orderBy: { disagreementScore: "desc" },
    take: 60,
    include: { stock: { select: { id: true, name: true, nseSymbol: true, slug: true, marketCapBand: true, marketCapCr: true, sector: { select: { name: true } } } } },
  });

  const stockIds = rows.map((r) => r.stockId);
  const txs = await prisma.fundTransaction.findMany({
    where: { periodEnd, provenance, stockId: { in: stockIds } },
    include: {
      fund: {
        select: {
          id: true, shortName: true, category: true, aumCr: true,
          house: { select: { shortName: true } },
          qualityScores: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1, select: { score: true } },
        },
      },
    },
  });

  const byStock = new Map<string, typeof txs>();
  for (const t of txs) {
    const arr = byStock.get(t.stockId) ?? [];
    arr.push(t);
    byStock.set(t.stockId, arr);
  }

  return rows.map((r) => {
    const all = byStock.get(r.stockId) ?? [];
    const bulls = all.filter((t) => t.status === "ADDED" || t.status === "INITIATED");
    const bears = all.filter((t) => t.status === "REDUCED" || t.status === "EXITED");
    const q = (list: typeof all) => {
      const vals = list.map((t) => t.fund.qualityScores[0]?.score).filter((v): v is number => v !== undefined);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const cats = (list: typeof all) => [...new Set(list.map((t) => t.fund.category))];

    return {
      id: r.stockId,
      symbol: r.stock.nseSymbol ?? r.stock.name,
      name: r.stock.name,
      slug: r.stock.slug,
      sector: r.stock.sector?.name ?? null,
      band: r.stock.marketCapBand,
      marketCapCr: r.stock.marketCapCr,
      disagreementScore: r.disagreementScore ?? 0,
      owners: r.owners,
      bullCount: bulls.length,
      bearCount: bears.length,
      newBuyers: r.initiations,
      exits: r.exits,
      netWeightBps: r.aggregateWeightChangeBps,
      bullQuality: q(bulls),
      bearQuality: q(bears),
      bullFlowCr: bulls.reduce((a, t) => a + (t.estimatedFlowCr ?? 0), 0),
      bearFlowCr: Math.abs(bears.reduce((a, t) => a + (t.estimatedFlowCr ?? 0), 0)),
      bullCategories: cats(bulls),
      bearCategories: cats(bears),
      topBulls: bulls
        .sort((a, b) => b.weightChangeBps - a.weightChangeBps)
        .slice(0, 5)
        .map((t) => ({ id: t.fundId, name: t.fund.shortName, house: t.fund.house.shortName, bps: t.weightChangeBps, quality: t.fund.qualityScores[0]?.score ?? null, status: t.status as string })),
      topBears: bears
        .sort((a, b) => a.weightChangeBps - b.weightChangeBps)
        .slice(0, 5)
        .map((t) => ({ id: t.fundId, name: t.fund.shortName, house: t.fund.house.shortName, bps: t.weightChangeBps, quality: t.fund.qualityScores[0]?.score ?? null, status: t.status as string })),
    };
  });
});

export type DisagreementRow = Awaited<ReturnType<typeof getDisagreementTable>>[number];
