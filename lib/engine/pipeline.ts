import { Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { computeAllTransactions } from "./transactions";
import { persistFundPerformance } from "./performance";
import { computeAndStoreFundQuality } from "./fund-quality";
import { computeAndStoreManagerDna } from "./manager-dna";
import { computeSectorAggregates, computeSectorExposures } from "./sector";
import { computeAndStoreStockStats } from "./stock-stats";
import { generateSignals } from "./signals";
import { evaluateAlerts } from "./alerts";

/**
 * MONTHLY RECOMPUTE PIPELINE (spec §34)
 *
 * Order is load-bearing:
 *   transactions → performance → fund quality → manager DNA →
 *   sector exposure → sector aggregates → stock stats → signals → alerts
 *
 * Fund quality must exist before stock stats, because "smart money" weighting
 * reads it. Manager DNA must exist before stock stats for the same reason.
 * Every step is idempotent, so a re-run repairs rather than duplicates.
 */

export type PipelineStep = { step: string; ms: number; detail: string };

export async function recomputeMonth(
  periodEnd: Date,
  provenance: Provenance,
  opts: { skipPerformance?: boolean } = {},
): Promise<{ periodEnd: string; steps: PipelineStep[] }> {
  const steps: PipelineStep[] = [];
  const time = async (step: string, fn: () => Promise<string>) => {
    const t0 = Date.now();
    const detail = await fn();
    steps.push({ step, ms: Date.now() - t0, detail });
  };

  await time("transactions", async () => {
    const results = await computeAllTransactions(periodEnd, { provenance });
    const total = results.reduce((a, r) => a + r.transactions, 0);
    const skipped = results.filter((r) => r.skippedReason).length;
    return `${results.length} funds diffed, ${total} transactions, ${skipped} skipped`;
  });

  if (!opts.skipPerformance) {
    await time("performance", async () => {
      const funds = await prisma.fund.findMany({ where: { provenance, active: true }, select: { id: true } });
      let n = 0;
      for (const f of funds) if (await persistFundPerformance(f.id, periodEnd, provenance)) n++;
      return `${n}/${funds.length} funds scored on NAV history`;
    });
  }

  await time("fundQuality", async () => {
    const funds = await prisma.fund.findMany({ where: { provenance, active: true }, select: { id: true } });
    let n = 0;
    for (const f of funds) if (await computeAndStoreFundQuality(f.id, periodEnd, provenance)) n++;
    return `${n}/${funds.length} fund quality scores`;
  });

  await time("managerDna", async () => {
    const r = await computeAndStoreManagerDna(periodEnd, provenance);
    return `${r.managers} manager fingerprints`;
  });

  await time("sectorExposure", async () => {
    const r = await computeSectorExposures(periodEnd, provenance);
    return `${r.funds} funds across ${r.sectors} sectors`;
  });

  await time("sectorAggregates", async () => {
    const r = await computeSectorAggregates(periodEnd, provenance);
    return `${r.sectors} sector aggregates`;
  });

  await time("stockStats", async () => {
    const r = await computeAndStoreStockStats(periodEnd, provenance);
    return `${r.stocks} stocks scored`;
  });

  await time("signals", async () => {
    const r = await generateSignals(periodEnd, provenance);
    return `${r.signals} signals generated`;
  });

  await time("alerts", async () => {
    const r = await evaluateAlerts(periodEnd, provenance);
    return `${r.fired} alert events`;
  });

  return { periodEnd: periodEnd.toISOString().slice(0, 10), steps };
}

/** Recompute a contiguous range, oldest first (consecutive-month counters need it). */
export async function recomputeRange(periods: Date[], provenance: Provenance, opts: { skipPerformance?: boolean } = {}) {
  const out = [];
  for (const p of [...periods].sort((a, b) => a.getTime() - b.getTime())) {
    out.push(await recomputeMonth(p, provenance, opts));
  }
  return out;
}
