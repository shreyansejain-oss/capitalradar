import "dotenv/config";
import { Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";
import { computeAndStoreStockStats } from "@/lib/engine/stock-stats";
import { generateSignals } from "@/lib/engine/signals";
import { recomputeMonth } from "@/lib/engine/pipeline";
import { computeSectorAggregates } from "@/lib/engine/sector";

/**
 * Recompute derived analytics without re-ingesting.
 *   npm run recompute                 # scores + signals for every stored month
 *   npm run recompute -- --full       # the whole pipeline, including transactions
 *   npm run recompute -- --month 2026-08-31
 */
async function main() {
  const args = process.argv.slice(2);
  const full = args.includes("--full");
  const monthArg = args.indexOf("--month") >= 0 ? args[args.indexOf("--month") + 1] : null;
  const provenance = activeProvenance();

  const periods = monthArg
    ? [new Date(`${monthArg}T00:00:00.000Z`)]
    : (
        await prisma.monthlyPortfolioSnapshot.groupBy({
          by: ["periodEnd"],
          where: { provenance, isCurrent: true, validated: true },
          orderBy: { periodEnd: "asc" },
        })
      ).map((r) => r.periodEnd);

  console.log(`\n  recomputing ${periods.length} month(s) [${provenance}]${full ? " — full pipeline" : " — scores and signals only"}\n`);

  for (const p of periods) {
    const t0 = Date.now();
    if (full) {
      await recomputeMonth(p, provenance as Provenance);
    } else {
      await computeSectorAggregates(p, provenance as Provenance);
      await computeAndStoreStockStats(p, provenance as Provenance);
      await generateSignals(p, provenance as Provenance);
    }
    console.log(`    ${p.toISOString().slice(0, 10)}  ${Date.now() - t0}ms`);
  }
  console.log("\n  done\n");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
