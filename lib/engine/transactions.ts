import { PositionStatus, Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { POSITION_NOISE_BPS } from "@/lib/config/scoring";
import { prevMonthEnd } from "@/lib/util/date";
import { validateWeightJump } from "@/lib/parsers/validate";

/**
 * THE TRANSACTION ENGINE (spec §7)
 *
 * "The CHANGE is the product." This module compares each fund's current
 * month-end holdings against the previous month-end and classifies every
 * position into INITIATED / ADDED / UNCHANGED / REDUCED / EXITED.
 *
 * Design notes:
 *  - Only VALIDATED, CURRENT snapshots participate. A snapshot that failed data
 *    quality never generates transactions, because a bad parse would otherwise
 *    manufacture a spectacular fake "signal".
 *  - Positions moving less than POSITION_NOISE_BPS are UNCHANGED. Portfolio
 *    weights drift with prices alone; treating 0.4 bps as a "buy" is noise.
 *  - The engine is idempotent: recomputing a month replaces that month's
 *    transactions, and never touches holdings or snapshots.
 */

export type ClassifyInput = {
  previousWeight: number | null;
  currentWeight: number | null;
  noiseBps?: number;
};

export function classifyPosition({ previousWeight, currentWeight, noiseBps = POSITION_NOISE_BPS }: ClassifyInput): PositionStatus {
  const prev = previousWeight ?? 0;
  const cur = currentWeight ?? 0;
  const hadPosition = prev > 0;
  const hasPosition = cur > 0;

  if (!hadPosition && hasPosition) return PositionStatus.INITIATED;
  if (hadPosition && !hasPosition) return PositionStatus.EXITED;
  if (!hadPosition && !hasPosition) return PositionStatus.UNCHANGED;

  const deltaBps = (cur - prev) * 100;
  if (deltaBps > noiseBps) return PositionStatus.ADDED;
  if (deltaBps < -noiseBps) return PositionStatus.REDUCED;
  return PositionStatus.UNCHANGED;
}

export type ComputeResult = {
  fundId: string;
  periodEnd: Date;
  previousPeriodEnd: Date | null;
  transactions: number;
  initiated: number;
  exited: number;
  added: number;
  reduced: number;
  skippedReason?: string;
};

export async function computeFundTransactions(
  fundId: string,
  periodEnd: Date,
  opts: { provenance?: Provenance } = {},
): Promise<ComputeResult> {
  const provenance = opts.provenance ?? Provenance.LIVE;
  const base: ComputeResult = {
    fundId, periodEnd, previousPeriodEnd: null,
    transactions: 0, initiated: 0, exited: 0, added: 0, reduced: 0,
  };

  const current = await prisma.monthlyPortfolioSnapshot.findFirst({
    where: { fundId, periodEnd, isCurrent: true, provenance },
    include: { holdings: { where: { stockId: { not: null } } } },
  });
  if (!current) return { ...base, skippedReason: "no snapshot for period" };
  if (!current.validated) return { ...base, skippedReason: "snapshot failed validation" };

  // The immediately-preceding snapshot, which may be older than one month if
  // the AMC skipped a disclosure. Using the true previous snapshot (rather than
  // assuming M-1) prevents a data gap from being read as a mass exit.
  const previous = await prisma.monthlyPortfolioSnapshot.findFirst({
    where: { fundId, periodEnd: { lt: periodEnd }, isCurrent: true, validated: true, provenance },
    orderBy: { periodEnd: "desc" },
    include: { holdings: { where: { stockId: { not: null } } } },
  });

  const fund = await prisma.fund.findUnique({ where: { id: fundId }, select: { aumCr: true } });
  const aum = fund?.aumCr ?? null;

  if (!previous) {
    // First observation of this fund. Positions are recorded as holdings but NOT
    // as INITIATED — we have no evidence they are new, only that this is the
    // first month we looked. Calling them initiations would fabricate signal.
    await prisma.fundHolding.updateMany({
      where: { snapshotId: current.id },
      data: { positionStatus: PositionStatus.UNCHANGED, previousWeight: null, weightChange: null },
    });
    return { ...base, skippedReason: "first snapshot for fund — no prior period to diff against" };
  }

  const prevByStock = new Map(previous.holdings.filter((h) => h.stockId).map((h) => [h.stockId!, h]));
  const curByStock = new Map(current.holdings.filter((h) => h.stockId).map((h) => [h.stockId!, h]));
  const allStockIds = new Set([...prevByStock.keys(), ...curByStock.keys()]);

  const txRows: Array<{
    fundId: string; stockId: string; snapshotId: string; periodEnd: Date; previousPeriodEnd: Date;
    status: PositionStatus; previousWeight: number; currentWeight: number; weightChangeBps: number;
    sharesChange: number | null; marketValueChangeCr: number | null; estimatedFlowCr: number | null;
    provenance: Provenance;
  }> = [];
  const holdingUpdates: Array<{ id: string; previousWeight: number; weightChange: number; sharesChange: number | null; marketValueChange: number | null; status: PositionStatus }> = [];
  const counts = { initiated: 0, exited: 0, added: 0, reduced: 0 };

  for (const stockId of allStockIds) {
    const prev = prevByStock.get(stockId);
    const cur = curByStock.get(stockId);
    const previousWeight = prev?.portfolioWeight ?? 0;
    const currentWeight = cur?.portfolioWeight ?? 0;
    const status = classifyPosition({ previousWeight, currentWeight });
    const weightChangeBps = (currentWeight - previousWeight) * 100;

    const sharesChange = cur?.shares != null || prev?.shares != null
      ? (cur?.shares ?? 0) - (prev?.shares ?? 0)
      : null;
    const marketValueChangeCr = cur?.marketValueCr != null || prev?.marketValueCr != null
      ? (cur?.marketValueCr ?? 0) - (prev?.marketValueCr ?? 0)
      : null;

    // Rupee relevance: a 50 bps move in a ₹40,000 Cr fund is ₹200 Cr of demand;
    // the same move in a ₹500 Cr fund is ₹2.5 Cr. Aggregation must respect that.
    const estimatedFlowCr = aum != null ? (weightChangeBps / 10000) * aum : marketValueChangeCr;

    if (cur) {
      holdingUpdates.push({
        id: cur.id,
        previousWeight,
        weightChange: currentWeight - previousWeight,
        sharesChange,
        marketValueChange: marketValueChangeCr,
        status,
      });
    }

    if (status === PositionStatus.UNCHANGED) continue;

    txRows.push({
      fundId, stockId, snapshotId: current.id, periodEnd,
      previousPeriodEnd: previous.periodEnd,
      status, previousWeight, currentWeight, weightChangeBps,
      sharesChange, marketValueChangeCr, estimatedFlowCr,
      provenance,
    });

    if (status === PositionStatus.INITIATED) counts.initiated++;
    else if (status === PositionStatus.EXITED) counts.exited++;
    else if (status === PositionStatus.ADDED) counts.added++;
    else if (status === PositionStatus.REDUCED) counts.reduced++;

    const jumpIssue = validateWeightJump(cur?.rawName ?? prev?.rawName ?? "", previousWeight, currentWeight);
    if (jumpIssue) {
      await prisma.dataQualityIssue.create({
        data: {
          snapshotId: current.id,
          rule: jumpIssue.rule,
          severity: jumpIssue.severity,
          message: jumpIssue.message,
          context: (jumpIssue.context ?? {}) as object,
        },
      });
    }
  }

  // Idempotent replace for this fund-month.
  await prisma.$transaction([
    prisma.fundTransaction.deleteMany({ where: { fundId, periodEnd } }),
    prisma.fundTransaction.createMany({ data: txRows, skipDuplicates: true }),
  ]);

  for (const u of holdingUpdates) {
    await prisma.fundHolding.update({
      where: { id: u.id },
      data: {
        previousWeight: u.previousWeight,
        weightChange: u.weightChange,
        sharesChange: u.sharesChange,
        marketValueChange: u.marketValueChange,
        positionStatus: u.status,
      },
    });
  }

  await propagateToManagers(fundId, periodEnd, txRows, provenance);

  return {
    ...base,
    previousPeriodEnd: previous.periodEnd,
    transactions: txRows.length,
    ...counts,
  };
}

/** Attribute each fund transaction to whoever actually managed the fund then. */
async function propagateToManagers(
  fundId: string,
  periodEnd: Date,
  txRows: Array<{ stockId: string; status: PositionStatus; weightChangeBps: number; estimatedFlowCr: number | null }>,
  provenance: Provenance,
) {
  const tenures = await prisma.managerTenure.findMany({
    where: {
      fundId,
      startDate: { lte: periodEnd },
      OR: [{ endDate: null }, { endDate: { gte: periodEnd } }],
    },
  });
  if (!tenures.length) return;

  await prisma.managerTransaction.deleteMany({ where: { fundId, periodEnd } });
  const rows = tenures.flatMap((t) =>
    txRows.map((tx) => ({
      managerId: t.managerId,
      fundId,
      stockId: tx.stockId,
      periodEnd,
      status: tx.status,
      weightChangeBps: tx.weightChangeBps,
      estimatedFlowCr: tx.estimatedFlowCr,
      provenance,
    })),
  );
  if (rows.length) await prisma.managerTransaction.createMany({ data: rows, skipDuplicates: true });
}

/** Compute transactions for every fund with a snapshot in the given month. */
export async function computeAllTransactions(
  periodEnd: Date,
  opts: { provenance?: Provenance } = {},
): Promise<ComputeResult[]> {
  const provenance = opts.provenance ?? Provenance.LIVE;
  const snapshots = await prisma.monthlyPortfolioSnapshot.findMany({
    where: { periodEnd, isCurrent: true, provenance },
    select: { fundId: true },
  });
  const out: ComputeResult[] = [];
  for (const s of snapshots) out.push(await computeFundTransactions(s.fundId, periodEnd, { provenance }));
  return out;
}

export { prevMonthEnd };
