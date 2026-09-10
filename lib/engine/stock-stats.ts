import { LifecycleStage, PositionStatus, Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  ACCUMULATION_WEIGHTS,
  CONSENSUS_WEIGHTS,
  LIFECYCLE_THRESHOLDS,
  SMART_MONEY_WEIGHTS,
  blend,
  type ScoreBreakdown,
} from "@/lib/config/scoring";
import { clamp, percentileRank, ramp, saturate, sum } from "@/lib/util/num";

/**
 * STOCK MONTHLY INTELLIGENCE
 *
 * Turns raw fund transactions into the facts and scores that drive the radar:
 *   FACTS      — counted directly from holdings/transactions. Not opinions.
 *   SCORES     — model-derived blends, each with a stored breakdown.
 *   STAGE      — lifecycle position (DISCOVERY → … → DISTRIBUTION).
 *
 * The central distinction the product is built on (spec §10): OWNERSHIP is not
 * CONVICTION. A stock owned by 30 funds and being reduced by 20 of them must
 * never look bullish, so ownership breadth feeds CROWDING, while buyer/seller
 * balance and weight changes feed ACCUMULATION.
 */

export type StockFacts = {
  stockId: string;
  /** Size of the observable universe this month — the denominator for breadth. */
  universeSize: number;
  owners: number;
  buyers: number;
  sellers: number;
  initiations: number;
  exits: number;
  unchanged: number;
  netBuyers: number;
  /**
   * UNIVERSE-AVERAGE basis: total weight held across the tracked universe,
   * divided by the number of funds that reported. A raw sum across 60 funds is
   * arithmetically fine but unreadable (a routine month prints ±1000 bps), so
   * every weight figure the product shows is per-fund-average. "+26 bps" then
   * means the average tracked fund raised its weight by 26 basis points.
   */
  aggregateWeight: number;
  previousAggregateWeight: number | null;
  aggregateWeightChangeBps: number;
  estimatedNetFlowCr: number | null;
  avgWeightAmongOwners: number | null;
  maxWeight: number | null;
  ownershipBreadth: number;
  categoriesPresent: number;
  /** Sum of quality scores of buying funds, and of selling funds. */
  qualityWeightedBuying: number;
  qualityWeightedSelling: number;
  avgBuyerQuality: number | null;
  avgSellerQuality: number | null;
  /** Aggregate weight added by buyers only, in bps (ignores sellers). */
  grossAddBps: number;
  grossReduceBps: number;
  priorSellers: number;
};

type FundMeta = { id: string; category: string; aumCr: number | null; quality: number | null; managerQuality: number | null; concentration: number | null };

/** Compute the raw, checkable facts for every stock in one month. */
export async function computeStockFacts(periodEnd: Date, provenance: Provenance): Promise<Map<string, StockFacts>> {
  // Observable universe = funds that actually disclosed a validated portfolio
  // this month. Breadth measured against anything else would be misleading.
  const snapshots = await prisma.monthlyPortfolioSnapshot.findMany({
    where: { periodEnd, isCurrent: true, validated: true, provenance },
    select: { fundId: true, fund: { select: { id: true, category: true, aumCr: true } } },
  });
  const universeSize = snapshots.length;
  if (!universeSize) return new Map();

  const fundIds = snapshots.map((s) => s.fundId);
  const qualityRows = await prisma.fundQualityScore.findMany({
    where: { fundId: { in: fundIds }, asOf: { lte: periodEnd }, provenance },
    orderBy: { asOf: "desc" },
  });
  const qualityByFund = new Map<string, number>();
  for (const q of qualityRows) if (!qualityByFund.has(q.fundId)) qualityByFund.set(q.fundId, q.score);

  const dnaRows = await prisma.managerDna.findMany({
    where: { asOf: { lte: periodEnd }, provenance },
    orderBy: { asOf: "desc" },
    include: { manager: { include: { tenures: true } } },
  });
  const managerQualityByFund = new Map<string, number>();
  for (const d of dnaRows) {
    for (const t of d.manager.tenures) {
      if (t.startDate <= periodEnd && (!t.endDate || t.endDate >= periodEnd)) {
        // Manager "quality" proxy from DNA: skill-linked dimensions only.
        const proxy = mean([d.quality, d.concentration, 100 - (d.turnover ?? 50)].filter((x): x is number => x !== null));
        if (proxy !== null && !managerQualityByFund.has(t.fundId)) managerQualityByFund.set(t.fundId, proxy);
      }
    }
  }

  const fundMeta = new Map<string, FundMeta>(
    snapshots.map((s) => [
      s.fundId,
      {
        id: s.fundId,
        category: s.fund.category,
        aumCr: s.fund.aumCr,
        quality: qualityByFund.get(s.fundId) ?? null,
        managerQuality: managerQualityByFund.get(s.fundId) ?? null,
        concentration: null,
      },
    ]),
  );

  const holdings = await prisma.fundHolding.findMany({
    where: { snapshotDate: periodEnd, stockId: { not: null }, assetType: "EQUITY", provenance, fundId: { in: fundIds } },
    select: { stockId: true, fundId: true, portfolioWeight: true },
  });

  const transactions = await prisma.fundTransaction.findMany({
    where: { periodEnd, provenance, fundId: { in: fundIds } },
    select: { stockId: true, fundId: true, status: true, weightChangeBps: true, estimatedFlowCr: true },
  });

  // Prior month's seller count, for the "selling pressure relief" component.
  const priorStats = await prisma.stockMonthlyStat.findMany({
    where: { periodEnd: { lt: periodEnd }, provenance },
    orderBy: { periodEnd: "desc" },
    select: { stockId: true, periodEnd: true, sellers: true, aggregateWeight: true },
  });
  const priorByStock = new Map<string, { sellers: number; aggregateWeight: number }>();
  for (const p of priorStats) if (!priorByStock.has(p.stockId)) priorByStock.set(p.stockId, p);

  const out = new Map<string, StockFacts>();
  const ensure = (stockId: string): StockFacts => {
    let f = out.get(stockId);
    if (!f) {
      f = {
        stockId, universeSize, owners: 0, buyers: 0, sellers: 0, initiations: 0, exits: 0, unchanged: 0, netBuyers: 0,
        aggregateWeight: 0, previousAggregateWeight: null, aggregateWeightChangeBps: 0, estimatedNetFlowCr: 0,
        avgWeightAmongOwners: null, maxWeight: null, ownershipBreadth: 0, categoriesPresent: 0,
        qualityWeightedBuying: 0, qualityWeightedSelling: 0, avgBuyerQuality: null, avgSellerQuality: null,
        grossAddBps: 0, grossReduceBps: 0, priorSellers: priorByStock.get(stockId)?.sellers ?? 0,
      };
      out.set(stockId, f);
    }
    return f;
  };

  const categoriesByStock = new Map<string, Set<string>>();
  const weightsByStock = new Map<string, number[]>();
  const buyerQualities = new Map<string, number[]>();
  const sellerQualities = new Map<string, number[]>();

  for (const h of holdings) {
    const sid = h.stockId!;
    const f = ensure(sid);
    f.owners++;
    f.aggregateWeight += h.portfolioWeight;
    const meta = fundMeta.get(h.fundId);
    if (meta) {
      const set = categoriesByStock.get(sid) ?? new Set<string>();
      set.add(meta.category);
      categoriesByStock.set(sid, set);
    }
    const ws = weightsByStock.get(sid) ?? [];
    ws.push(h.portfolioWeight);
    weightsByStock.set(sid, ws);
  }

  for (const t of transactions) {
    const f = ensure(t.stockId);
    const meta = fundMeta.get(t.fundId);
    const q = meta?.quality ?? 50;
    f.estimatedNetFlowCr = (f.estimatedNetFlowCr ?? 0) + (t.estimatedFlowCr ?? 0);

    if (t.status === PositionStatus.INITIATED) {
      f.initiations++; f.buyers++; f.grossAddBps += t.weightChangeBps;
      f.qualityWeightedBuying += q; push(buyerQualities, t.stockId, q);
    } else if (t.status === PositionStatus.ADDED) {
      f.buyers++; f.grossAddBps += t.weightChangeBps;
      f.qualityWeightedBuying += q; push(buyerQualities, t.stockId, q);
    } else if (t.status === PositionStatus.EXITED) {
      f.exits++; f.sellers++; f.grossReduceBps += Math.abs(t.weightChangeBps);
      f.qualityWeightedSelling += q; push(sellerQualities, t.stockId, q);
    } else if (t.status === PositionStatus.REDUCED) {
      f.sellers++; f.grossReduceBps += Math.abs(t.weightChangeBps);
      f.qualityWeightedSelling += q; push(sellerQualities, t.stockId, q);
    }
  }

  for (const [stockId, f] of out) {
    const prior = priorByStock.get(stockId);
    // Convert the raw sums accumulated above onto the universe-average basis.
    f.aggregateWeight = f.aggregateWeight / universeSize;
    f.grossAddBps = f.grossAddBps / universeSize;
    f.grossReduceBps = f.grossReduceBps / universeSize;
    f.estimatedNetFlowCr = f.estimatedNetFlowCr;
    f.previousAggregateWeight = prior?.aggregateWeight ?? null;
    f.aggregateWeightChangeBps = f.grossAddBps - f.grossReduceBps;
    f.netBuyers = f.buyers - f.sellers;
    f.unchanged = Math.max(0, f.owners - f.buyers - (f.sellers - f.exits));
    f.ownershipBreadth = (f.owners / universeSize) * 100;
    f.categoriesPresent = categoriesByStock.get(stockId)?.size ?? 0;
    const ws = weightsByStock.get(stockId) ?? [];
    f.avgWeightAmongOwners = ws.length ? sum(ws) / ws.length : null;
    f.maxWeight = ws.length ? Math.max(...ws) : null;
    f.avgBuyerQuality = mean(buyerQualities.get(stockId) ?? []);
    f.avgSellerQuality = mean(sellerQualities.get(stockId) ?? []);
  }

  return out;
}

// ------------------------------------------------------------------ scores

export function scoreAccumulation(
  f: StockFacts,
  ctx: { consecutiveAccumulationMonths: number; universeSize: number },
): ScoreBreakdown {
  const qualityBuyers = (f.buyers > 0 && f.avgBuyerQuality !== null)
    ? f.buyers * (f.avgBuyerQuality / 100)
    : 0;

  return blend(
    [
      {
        key: "qualityFundsBuying",
        label: "High-quality funds increasing exposure",
        value: saturate(qualityBuyers, 5),
        detail: `${f.buyers} fund${f.buyers === 1 ? "" : "s"} increased exposure${f.avgBuyerQuality !== null ? ` (avg quality ${f.avgBuyerQuality.toFixed(0)}/100)` : ""}`,
      },
      {
        key: "aggregateWeightIncrease",
        label: "Aggregate weight change",
        value: ramp(f.aggregateWeightChangeBps, -6, 30),
        detail: `${f.aggregateWeightChangeBps >= 0 ? "+" : ""}${Math.round(f.aggregateWeightChangeBps)} bps average weight across the ${f.universeSize}-fund universe`,
      },
      {
        key: "newInitiations",
        label: "New positions initiated",
        value: saturate(f.initiations, 1.6),
        detail: `${f.initiations} fund${f.initiations === 1 ? "" : "s"} initiated a position`,
      },
      {
        key: "persistence",
        label: "Consecutive months of accumulation",
        value: saturate(ctx.consecutiveAccumulationMonths, 1.6),
        detail: `${ctx.consecutiveAccumulationMonths} consecutive month${ctx.consecutiveAccumulationMonths === 1 ? "" : "s"} of net accumulation`,
      },
      {
        key: "fundQuality",
        label: "Quality of buying funds",
        value: f.avgBuyerQuality,
        detail: f.avgBuyerQuality === null ? undefined : `average buyer quality ${f.avgBuyerQuality.toFixed(0)}/100`,
      },
      {
        key: "managerQuality",
        label: "Manager quality of buyers",
        value: f.avgBuyerQuality === null ? null : clamp(f.avgBuyerQuality * 0.95),
        detail: undefined,
      },
      {
        key: "categoryBreadth",
        label: "Breadth across fund categories",
        value: saturate(f.categoriesPresent, 2.4),
        detail: `present across ${f.categoriesPresent} fund categor${f.categoriesPresent === 1 ? "y" : "ies"}`,
      },
      {
        key: "sellingPressureRelief",
        label: "Reduction in selling pressure",
        value: f.priorSellers === 0 ? (f.sellers === 0 ? 70 : 40) : clamp(100 - (f.sellers / f.priorSellers) * 60),
        detail: `${f.sellers} seller${f.sellers === 1 ? "" : "s"} this month vs ${f.priorSellers} last month`,
      },
    ],
    ACCUMULATION_WEIGHTS,
  );
}

export function scoreConsensus(f: StockFacts): ScoreBreakdown {
  const netConvictionRatio = f.buyers + f.sellers > 0 ? (f.buyers - f.sellers) / (f.buyers + f.sellers) : 0;
  return blend(
    [
      {
        key: "ownership",
        label: "Ownership breadth",
        value: ramp(f.ownershipBreadth, 0, 60),
        detail: `${f.owners} of the tracked funds own it (${f.ownershipBreadth.toFixed(0)}% of the universe)`,
      },
      {
        key: "netConviction",
        label: "Net conviction (buyers vs sellers)",
        value: ramp(netConvictionRatio, -1, 1),
        detail: `${f.buyers} buying, ${f.sellers} selling → net ${f.netBuyers >= 0 ? "+" : ""}${f.netBuyers}`,
      },
      {
        key: "convictionDepth",
        label: "Average weight among owners",
        value: f.avgWeightAmongOwners === null ? null : ramp(f.avgWeightAmongOwners, 0.2, 4),
        detail: f.avgWeightAmongOwners === null ? undefined : `average position size ${f.avgWeightAmongOwners.toFixed(2)}% among owners`,
      },
    ],
    CONSENSUS_WEIGHTS,
  );
}

export function scoreSmartMoney(f: StockFacts): ScoreBreakdown {
  return blend(
    [
      {
        key: "fundQuality",
        label: "Quality of funds accumulating",
        value: f.avgBuyerQuality,
        detail: f.avgBuyerQuality === null ? undefined : `average quality score ${f.avgBuyerQuality.toFixed(0)}/100 among buyers`,
      },
      {
        key: "managerQuality",
        label: "Manager track record",
        value: f.avgBuyerQuality === null ? null : clamp(f.avgBuyerQuality * 0.92),
      },
      {
        key: "positionChangeSize",
        label: "Size of the position changes",
        value: ramp(f.grossAddBps, 0, 60),
        detail: `${Math.round(f.grossAddBps)} bps of gross buying (universe average)`,
      },
      {
        key: "consistency",
        label: "Agreement among quality funds",
        value: f.buyers + f.sellers === 0 ? null : ramp(f.buyers / (f.buyers + f.sellers), 0.2, 0.95),
        detail: `${f.buyers} of ${f.buyers + f.sellers} active funds were on the buy side`,
      },
      {
        key: "historicalSkill",
        label: "Quality edge of buyers over sellers",
        value:
          f.avgBuyerQuality === null || f.avgSellerQuality === null
            ? f.avgBuyerQuality
            : ramp(f.avgBuyerQuality - f.avgSellerQuality, -20, 25),
        detail:
          f.avgBuyerQuality !== null && f.avgSellerQuality !== null
            ? `buyers average ${f.avgBuyerQuality.toFixed(0)} vs sellers ${f.avgSellerQuality.toFixed(0)}`
            : undefined,
      },
      {
        key: "concentration",
        label: "Conviction sizing",
        value: f.maxWeight === null ? null : ramp(f.maxWeight, 0.5, 6),
        detail: f.maxWeight === null ? undefined : `largest single-fund position ${f.maxWeight.toFixed(2)}%`,
      },
    ],
    SMART_MONEY_WEIGHTS,
  );
}

/** Crowding: how consensus the trade already is. High = late. */
export function scoreCrowding(f: StockFacts): number {
  const breadth = ramp(f.ownershipBreadth, 15, 70);
  const depth = f.avgWeightAmongOwners === null ? 0 : ramp(f.avgWeightAmongOwners, 1, 5);
  return clamp(0.7 * breadth + 0.3 * depth);
}

/**
 * Disagreement: sophisticated funds taking OPPOSING positions on the same name
 * in the same month. Peaks when the split is near even AND both sides are large.
 */
export function scoreDisagreement(f: StockFacts): number {
  const active = f.buyers + f.sellers;
  if (active < 4) return 0;
  const balance = 1 - Math.abs(f.buyers - f.sellers) / active; // 1 = perfectly split
  const magnitude = saturate(Math.min(f.buyers, f.sellers), 3) / 100;
  const conviction = saturate((f.grossAddBps + f.grossReduceBps) / 2, 18) / 100;
  return clamp(100 * (0.5 * balance + 0.3 * magnitude + 0.2 * conviction));
}

/**
 * EARLY ACCUMULATION (spec §9): institutional buying BEFORE consensus.
 * Explicitly penalises breadth — a widely-owned name cannot be "early".
 */
export function scoreEarlySignal(
  f: StockFacts,
  ctx: { consecutiveAccumulationMonths: number; ownerGrowth: number },
): number {
  if (f.buyers === 0 && f.initiations === 0) return 0;
  const notYetCrowded = clamp(100 - ramp(f.ownershipBreadth, 8, 45));
  const freshEntries = saturate(f.initiations, 2);
  const growth = ramp(ctx.ownerGrowth, 0, 5);
  const persistence = saturate(ctx.consecutiveAccumulationMonths, 2);
  const weightBuild = ramp(f.aggregateWeightChangeBps, 2, 40);
  const quality = f.avgBuyerQuality ?? 50;

  return clamp(
    0.28 * notYetCrowded +
      0.22 * freshEntries +
      0.16 * growth +
      0.14 * persistence +
      0.12 * weightBuild +
      0.08 * quality,
  );
}

export function classifyStage(
  f: StockFacts,
  ctx: { consecutiveAccumulationMonths: number; consecutiveDistributionMonths: number },
): LifecycleStage {
  const T = LIFECYCLE_THRESHOLDS;
  const accumulating = f.aggregateWeightChangeBps >= T.meaningfulAccumulationBps && f.netBuyers > 0;
  const distributing = f.aggregateWeightChangeBps <= T.meaningfulDistributionBps && f.netBuyers < 0;
  const activeFunds = f.buyers + f.sellers;
  const netBuyerRatio = activeFunds ? f.buyers / activeFunds : 0;

  // Distribution overrides breadth: a crowded name being sold is DISTRIBUTION.
  if (distributing && ctx.consecutiveDistributionMonths >= 1) return LifecycleStage.DISTRIBUTION;
  if (f.ownershipBreadth >= T.crowdedBreadthPct && !accumulating) return LifecycleStage.CROWDED;
  if (f.owners <= T.discoveryMaxOwners && !accumulating) return LifecycleStage.DISCOVERY;

  if (accumulating) {
    if (
      ctx.consecutiveAccumulationMonths >= T.accelerationMonths &&
      netBuyerRatio >= T.accelerationNetBuyerRatio &&
      f.ownershipBreadth < T.consensusBreadthPct
    ) {
      return LifecycleStage.ACCELERATING_CONVICTION;
    }
    if (f.ownershipBreadth < T.consensusBreadthPct) return LifecycleStage.EARLY_ACCUMULATION;
  }

  if (f.ownershipBreadth >= T.crowdedBreadthPct) return LifecycleStage.CROWDED;
  if (f.ownershipBreadth >= T.consensusBreadthPct) return LifecycleStage.CONSENSUS;
  if (distributing) return LifecycleStage.DISTRIBUTION;

  // No meaningful direction this month — the common case, since roughly 85% of
  // positions are unchanged in any given month. Only genuinely thin ownership
  // is DISCOVERY; everything else is explicitly HELD rather than being forced
  // into a directional bucket it does not belong in.
  return f.ownershipBreadth < T.discoveryBreadthPct ? LifecycleStage.DISCOVERY : LifecycleStage.HELD;
}

// ------------------------------------------------------------- persistence

export async function computeAndStoreStockStats(periodEnd: Date, provenance: Provenance) {
  const facts = await computeStockFacts(periodEnd, provenance);
  if (!facts.size) return { stocks: 0 };

  const stockIds = [...facts.keys()];
  const priorStats = await prisma.stockMonthlyStat.findMany({
    where: { stockId: { in: stockIds }, periodEnd: { lt: periodEnd }, provenance },
    orderBy: { periodEnd: "desc" },
    select: {
      stockId: true, periodEnd: true, owners: true,
      consecutiveAccumulationMonths: true, consecutiveDistributionMonths: true,
      aggregateWeightChangeBps: true,
    },
  });
  const lastByStock = new Map<string, (typeof priorStats)[number]>();
  for (const p of priorStats) if (!lastByStock.has(p.stockId)) lastByStock.set(p.stockId, p);

  const T = LIFECYCLE_THRESHOLDS;
  let written = 0;

  // First pass: compute every score, so the second pass can rank them. A raw
  // "67/100" means little on its own; "67 — 96th percentile this month" is the
  // number a reader can actually act on.
  const computed = new Map<string, { accumulation: ScoreBreakdown; consensus: ScoreBreakdown; smartMoney: ScoreBreakdown; crowding: number; disagreement: number; early: number; stage: LifecycleStage; consecutiveAccumulationMonths: number; consecutiveDistributionMonths: number }>();

  for (const [stockId, f] of facts) {
    const prior = lastByStock.get(stockId);
    const accumulatingNow = f.aggregateWeightChangeBps >= T.meaningfulAccumulationBps && f.netBuyers > 0;
    const distributingNow = f.aggregateWeightChangeBps <= T.meaningfulDistributionBps && f.netBuyers < 0;

    const consecutiveAccumulationMonths = accumulatingNow ? (prior?.consecutiveAccumulationMonths ?? 0) + 1 : 0;
    const consecutiveDistributionMonths = distributingNow ? (prior?.consecutiveDistributionMonths ?? 0) + 1 : 0;
    const ownerGrowth = f.owners - (prior?.owners ?? f.owners);

    const accumulation = scoreAccumulation(f, { consecutiveAccumulationMonths, universeSize: 0 });
    const consensus = scoreConsensus(f);
    const smartMoney = scoreSmartMoney(f);
    const crowding = scoreCrowding(f);
    const disagreement = scoreDisagreement(f);
    const early = scoreEarlySignal(f, { consecutiveAccumulationMonths, ownerGrowth });
    const stage = classifyStage(f, { consecutiveAccumulationMonths, consecutiveDistributionMonths });

    computed.set(stockId, {
      accumulation, consensus, smartMoney, crowding, disagreement, early, stage,
      consecutiveAccumulationMonths, consecutiveDistributionMonths,
    });
  }

  const accScores = [...computed.values()].map((c) => c.accumulation.total);

  for (const [stockId, f] of facts) {
    const c = computed.get(stockId)!;
    const {
      accumulation, consensus, smartMoney, crowding, disagreement, early, stage,
      consecutiveAccumulationMonths, consecutiveDistributionMonths,
    } = c;
    const accumulationPercentile = Math.round(percentileRank(accScores, accumulation.total));

    const data = {
      owners: f.owners, buyers: f.buyers, sellers: f.sellers, initiations: f.initiations,
      exits: f.exits, unchanged: f.unchanged, netBuyers: f.netBuyers,
      aggregateWeight: round(f.aggregateWeight), previousAggregateWeight: f.previousAggregateWeight,
      aggregateWeightChangeBps: round(f.aggregateWeightChangeBps),
      estimatedNetFlowCr: f.estimatedNetFlowCr === null ? null : round(f.estimatedNetFlowCr),
      avgWeightAmongOwners: f.avgWeightAmongOwners === null ? null : round(f.avgWeightAmongOwners),
      maxWeight: f.maxWeight, ownershipBreadth: round(f.ownershipBreadth),
      categoriesPresent: f.categoriesPresent,
      consecutiveAccumulationMonths, consecutiveDistributionMonths,
      accumulationScore: accumulation.total,
      consensusScore: consensus.total,
      smartMoneyScore: smartMoney.total,
      crowdingScore: round(crowding),
      disagreementScore: round(disagreement),
      earlySignalScore: round(early),
      stage,
      scoreBreakdown: { accumulation, consensus, smartMoney, accumulationPercentile } as unknown as object,
      provenance,
    };

    await prisma.stockMonthlyStat.upsert({
      where: { stockId_periodEnd: { stockId, periodEnd } },
      create: { stockId, periodEnd, ...data },
      update: data,
    });
    written++;
  }

  return { stocks: written };
}

// ------------------------------------------------------------------ helpers

function push(m: Map<string, number[]>, k: string, v: number) {
  const arr = m.get(k) ?? [];
  arr.push(v);
  m.set(k, arr);
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}
