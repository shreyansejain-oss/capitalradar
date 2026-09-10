import "dotenv/config";
import { Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { generateDemoData } from "@/lib/demo/generate";
import { recomputeRange } from "@/lib/engine/pipeline";
import { syncSourceRegistry } from "@/lib/ingest/run";
import { RULE_CATALOG } from "@/lib/engine/alerts";

/**
 * Seeds the SIMULATED dataset and runs the full analytics pipeline over it.
 *   npm run seed:demo -- --months 24 --seed 20260910
 */
async function main() {
  const args = process.argv.slice(2);
  const getArg = (name: string, fallback: number) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
  };
  const months = getArg("months", 24);
  const seed = getArg("seed", 20260910);

  console.log(`\n  MF ALPHA RADAR — seeding SIMULATED dataset (${months} months, seed ${seed})\n`);
  const t0 = Date.now();

  const result = await generateDemoData({
    months,
    seed,
    onProgress: (m) => process.stdout.write(`    · ${m}\n`),
  });

  console.log(`\n  generated ${result.snapshots} snapshots / ${result.holdings} holdings in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`\n  running analytics pipeline over ${result.periods.length} months...\n`);

  const runs = await recomputeRange(result.periods, Provenance.DEMO);
  for (const r of runs.slice(-3)) {
    console.log(`    ${r.periodEnd}`);
    for (const s of r.steps) console.log(`      ${s.step.padEnd(18)} ${String(s.ms).padStart(6)}ms  ${s.detail}`);
  }

  await syncSourceRegistry();

  // A few starter alert rules so the alerts page is meaningful on first open.
  const existing = await prisma.alertRule.count();
  if (existing === 0) {
    for (const r of RULE_CATALOG.slice(0, 4)) {
      await prisma.alertRule.create({ data: { name: r.label, kind: r.kind, params: r.defaultParams as object } });
    }
    const last = result.periods[result.periods.length - 1];
    const { evaluateAlerts } = await import("@/lib/engine/alerts");
    const fired = await evaluateAlerts(last, Provenance.DEMO);
    console.log(`\n  seeded ${RULE_CATALOG.slice(0, 4).length} alert rules, ${fired.fired} events`);
  }

  const counts = {
    funds: await prisma.fund.count({ where: { provenance: Provenance.DEMO } }),
    stocks: await prisma.stock.count({ where: { provenance: Provenance.DEMO } }),
    snapshots: await prisma.monthlyPortfolioSnapshot.count({ where: { provenance: Provenance.DEMO } }),
    holdings: await prisma.fundHolding.count({ where: { provenance: Provenance.DEMO } }),
    transactions: await prisma.fundTransaction.count({ where: { provenance: Provenance.DEMO } }),
    stats: await prisma.stockMonthlyStat.count({ where: { provenance: Provenance.DEMO } }),
    signals: await prisma.signal.count({ where: { provenance: Provenance.DEMO } }),
  };
  console.log(`\n  DONE in ${((Date.now() - t0) / 1000).toFixed(1)}s`, counts, "\n");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
