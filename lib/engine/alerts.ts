import { Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * ALERT ENGINE (spec §33)
 *
 * Rules are evaluated against the freshly-computed month. Each rule kind maps to
 * a predicate over StockMonthlyStat, so an alert can always be traced back to
 * the exact row that triggered it. Events are unique per (rule, stock, period),
 * so a re-run never double-notifies.
 */

export type RuleKind =
  | "NEW_INITIATIONS_GTE"
  | "WEIGHT_CHANGE_GTE_BPS"
  | "CONSECUTIVE_ACCUMULATION_GTE"
  | "QUALITY_FUNDS_BUYING"
  | "ACCUMULATION_SCORE_GTE"
  | "DISTRIBUTION_SCORE_GTE"
  | "STAGE_ENTERS";

export const RULE_CATALOG: Array<{ kind: RuleKind; label: string; paramLabel: string; defaultParams: Record<string, unknown> }> = [
  { kind: "NEW_INITIATIONS_GTE", label: "N or more funds initiate a position", paramLabel: "Minimum initiations", defaultParams: { count: 5 } },
  { kind: "WEIGHT_CHANGE_GTE_BPS", label: "Aggregate MF weight increases by N bps", paramLabel: "Minimum bps", defaultParams: { bps: 50 } },
  { kind: "CONSECUTIVE_ACCUMULATION_GTE", label: "N consecutive months of accumulation", paramLabel: "Months", defaultParams: { months: 3 } },
  { kind: "QUALITY_FUNDS_BUYING", label: "Top-quality funds start buying", paramLabel: "Minimum buyer quality", defaultParams: { minQuality: 75, minBuyers: 2 } },
  { kind: "ACCUMULATION_SCORE_GTE", label: "MF Accumulation Score crosses N", paramLabel: "Score", defaultParams: { score: 80 } },
  { kind: "DISTRIBUTION_SCORE_GTE", label: "Distribution pressure crosses N", paramLabel: "Score", defaultParams: { score: 70 } },
  { kind: "STAGE_ENTERS", label: "Stock enters a lifecycle stage", paramLabel: "Stage", defaultParams: { stage: "EARLY_ACCUMULATION" } },
];

export async function evaluateAlerts(periodEnd: Date, provenance: Provenance) {
  const rules = await prisma.alertRule.findMany({ where: { enabled: true } });
  if (!rules.length) return { fired: 0 };

  const stats = await prisma.stockMonthlyStat.findMany({
    where: { periodEnd, provenance },
    include: { stock: { select: { id: true, name: true, nseSymbol: true, slug: true } } },
  });

  let fired = 0;
  for (const rule of rules) {
    const p = (rule.params ?? {}) as Record<string, number | string>;
    const scoped = rule.stockId ? stats.filter((s) => s.stockId === rule.stockId) : stats;

    for (const s of scoped) {
      let hit = false;
      let body = "";
      const sym = s.stock.nseSymbol ?? s.stock.name;

      switch (rule.kind as RuleKind) {
        case "NEW_INITIATIONS_GTE":
          hit = s.initiations >= Number(p.count ?? 5);
          body = `${s.initiations} funds initiated positions in ${sym} this month.`;
          break;
        case "WEIGHT_CHANGE_GTE_BPS":
          hit = s.aggregateWeightChangeBps >= Number(p.bps ?? 50);
          body = `Aggregate MF weight in ${sym} rose ${Math.round(s.aggregateWeightChangeBps)} bps.`;
          break;
        case "CONSECUTIVE_ACCUMULATION_GTE":
          hit = s.consecutiveAccumulationMonths >= Number(p.months ?? 3);
          body = `${sym} has now seen ${s.consecutiveAccumulationMonths} consecutive months of net accumulation.`;
          break;
        case "QUALITY_FUNDS_BUYING":
          hit = (s.smartMoneyScore ?? 0) >= Number(p.minQuality ?? 75) && s.buyers >= Number(p.minBuyers ?? 2);
          body = `High-quality funds are accumulating ${sym} (smart money ${Math.round(s.smartMoneyScore ?? 0)}/100, ${s.buyers} buyers).`;
          break;
        case "ACCUMULATION_SCORE_GTE":
          hit = (s.accumulationScore ?? 0) >= Number(p.score ?? 80);
          body = `${sym} MF Accumulation Score is ${Math.round(s.accumulationScore ?? 0)}/100.`;
          break;
        case "DISTRIBUTION_SCORE_GTE":
          hit = s.netBuyers < 0 && s.sellers >= 3 && -s.aggregateWeightChangeBps >= Number(p.score ?? 70);
          body = `${sym} is under distribution: ${s.sellers} funds reducing, ${Math.round(s.aggregateWeightChangeBps)} bps.`;
          break;
        case "STAGE_ENTERS":
          hit = String(s.stage) === String(p.stage ?? "EARLY_ACCUMULATION");
          body = `${sym} is now classified ${s.stage}.`;
          break;
      }

      if (!hit) continue;
      try {
        await prisma.alertEvent.create({
          data: {
            ruleId: rule.id,
            periodEnd,
            stockId: s.stockId,
            title: `${rule.name}: ${sym}`,
            body,
            payload: { accumulationScore: s.accumulationScore, initiations: s.initiations, buyers: s.buyers } as object,
          },
        });
        fired++;
      } catch {
        // Unique (rule, stock, period) — already fired for this month.
      }
    }
    await prisma.alertRule.update({ where: { id: rule.id }, data: { lastFiredAt: new Date() } });
  }
  return { fired };
}
