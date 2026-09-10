import { PositionStatus, Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { SECTOR_MOMENTUM_WEIGHTS, blend } from "@/lib/config/scoring";
import { ramp, saturate } from "@/lib/util/num";

/**
 * SECTOR ROTATION ENGINE (spec §12)
 *
 * Aggregates fund activity to sector level, per month, and derives a 0-100
 * rotation momentum score from the 1M change plus the 3M/6M/12M trends and the
 * breadth of fund participation. A sector can rise on one fund's giant bet; the
 * breadth term is what separates that from a genuine rotation.
 */

export async function computeSectorExposures(periodEnd: Date, provenance: Provenance) {
  const snapshots = await prisma.monthlyPortfolioSnapshot.findMany({
    where: { periodEnd, isCurrent: true, validated: true, provenance },
    select: { id: true, fundId: true },
  });
  if (!snapshots.length) return { funds: 0, sectors: 0 };

  const sectorIds = new Set<string>();
  for (const snap of snapshots) {
    const holdings = await prisma.fundHolding.findMany({
      where: { snapshotId: snap.id, assetType: "EQUITY", stockId: { not: null } },
      select: { portfolioWeight: true, stock: { select: { sectorId: true } } },
    });

    const bySector = new Map<string, { weight: number; count: number }>();
    for (const h of holdings) {
      const sid = h.stock?.sectorId;
      if (!sid) continue;
      const cur = bySector.get(sid) ?? { weight: 0, count: 0 };
      cur.weight += h.portfolioWeight;
      cur.count++;
      bySector.set(sid, cur);
    }

    for (const [sectorId, agg] of bySector) {
      sectorIds.add(sectorId);
      const prior = await prisma.sectorExposure.findFirst({
        where: { fundId: snap.fundId, sectorId, periodEnd: { lt: periodEnd }, provenance },
        orderBy: { periodEnd: "desc" },
        select: { weight: true },
      });
      const previousWeight = prior?.weight ?? null;
      await prisma.sectorExposure.upsert({
        where: { fundId_sectorId_periodEnd: { fundId: snap.fundId, sectorId, periodEnd } },
        create: {
          fundId: snap.fundId, sectorId, snapshotId: snap.id, periodEnd,
          weight: agg.weight, previousWeight,
          weightChangeBps: previousWeight === null ? null : (agg.weight - previousWeight) * 100,
          holdingsCount: agg.count, provenance,
        },
        update: {
          weight: agg.weight, previousWeight,
          weightChangeBps: previousWeight === null ? null : (agg.weight - previousWeight) * 100,
          holdingsCount: agg.count, snapshotId: snap.id,
        },
      });
    }
  }
  return { funds: snapshots.length, sectors: sectorIds.size };
}

export async function computeSectorAggregates(periodEnd: Date, provenance: Provenance) {
  const exposures = await prisma.sectorExposure.findMany({
    where: { periodEnd, provenance },
    select: { sectorId: true, fundId: true, weight: true, weightChangeBps: true },
  });
  if (!exposures.length) return { sectors: 0 };

  const fundCount = new Set(exposures.map((e) => e.fundId)).size;
  const bySector = new Map<string, typeof exposures>();
  for (const e of exposures) {
    const arr = bySector.get(e.sectorId) ?? [];
    arr.push(e);
    bySector.set(e.sectorId, arr);
  }

  // Rupee flow at sector level, attributed through fund transactions.
  const flows = await prisma.fundTransaction.findMany({
    where: { periodEnd, provenance },
    select: { estimatedFlowCr: true, status: true, stock: { select: { sectorId: true } } },
  });
  const flowBySector = new Map<string, number>();
  for (const f of flows) {
    const sid = f.stock?.sectorId;
    if (!sid) continue;
    flowBySector.set(sid, (flowBySector.get(sid) ?? 0) + (f.estimatedFlowCr ?? 0));
  }

  let written = 0;
  for (const [sectorId, rows] of bySector) {
    const aggregateWeight = rows.reduce((a, r) => a + r.weight, 0) / Math.max(1, fundCount);
    const changes = rows.map((r) => r.weightChangeBps ?? 0);
    const weightChangeBps = changes.reduce((a, b) => a + b, 0) / Math.max(1, fundCount);
    const fundsBuying = changes.filter((c) => c > 2).length;
    const fundsSelling = changes.filter((c) => c < -2).length;

    const history = await prisma.sectorAggregate.findMany({
      where: { sectorId, periodEnd: { lt: periodEnd }, provenance },
      orderBy: { periodEnd: "desc" },
      take: 12,
      select: { weightChangeBps: true },
    });
    const trend = (n: number) =>
      history.length >= n ? history.slice(0, n).reduce((a, h) => a + h.weightChangeBps, 0) + weightChangeBps : null;

    const trend3m = trend(2);
    const trend6m = trend(5);
    const trend12m = trend(11);

    const breakdown = blend(
      [
        { key: "weightChange1m", label: "1M aggregate weight change", value: ramp(weightChangeBps, -40, 90) },
        { key: "trend3m", label: "3M cumulative change", value: trend3m === null ? null : ramp(trend3m, -80, 180) },
        { key: "trend6m", label: "6M cumulative change", value: trend6m === null ? null : ramp(trend6m, -140, 300) },
        {
          key: "netFundParticipation",
          label: "Net funds adding",
          value: ramp(fundsBuying - fundsSelling, -Math.max(3, fundCount * 0.3), Math.max(3, fundCount * 0.4)),
        },
        { key: "breadth", label: "Breadth of participation", value: saturate(fundsBuying, Math.max(2, fundCount * 0.25)) },
      ],
      SECTOR_MOMENTUM_WEIGHTS,
    );

    await prisma.sectorAggregate.upsert({
      where: { sectorId_periodEnd: { sectorId, periodEnd } },
      create: {
        sectorId, periodEnd, aggregateWeight, weightChangeBps,
        fundsBuying, fundsSelling, netFundCount: fundsBuying - fundsSelling,
        estimatedNetFlowCr: flowBySector.get(sectorId) ?? null,
        trend3mBps: trend3m, trend6mBps: trend6m, trend12mBps: trend12m,
        momentumScore: breakdown.total, provenance,
      },
      update: {
        aggregateWeight, weightChangeBps, fundsBuying, fundsSelling,
        netFundCount: fundsBuying - fundsSelling,
        estimatedNetFlowCr: flowBySector.get(sectorId) ?? null,
        trend3mBps: trend3m, trend6mBps: trend6m, trend12mBps: trend12m,
        momentumScore: breakdown.total,
      },
    });
    written++;
  }
  return { sectors: written };
}

/** The stocks actually driving a sector's signal, for the drill-down. */
export async function sectorDrivers(sectorId: string, periodEnd: Date, provenance: Provenance, limit = 12) {
  const stats = await prisma.stockMonthlyStat.findMany({
    where: { periodEnd, provenance, stock: { sectorId } },
    orderBy: { aggregateWeightChangeBps: "desc" },
    include: { stock: { select: { id: true, name: true, slug: true, nseSymbol: true } } },
  });
  return {
    buying: stats.filter((s) => s.aggregateWeightChangeBps > 0).slice(0, limit),
    selling: stats.filter((s) => s.aggregateWeightChangeBps < 0).slice(-limit).reverse(),
  };
}

export async function topSectorMovers(periodEnd: Date, provenance: Provenance, limit = 12) {
  return prisma.sectorAggregate.findMany({
    where: { periodEnd, provenance },
    orderBy: { momentumScore: "desc" },
    take: limit,
    include: { sector: true },
  });
}

export { PositionStatus };
