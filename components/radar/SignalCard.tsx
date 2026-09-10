import Link from "next/link";
import { cn } from "@/lib/util/cn";
import { Badge, StageBadge, type Tone } from "@/components/ui/SignalBadge";
import { ScoreBar } from "@/components/ui/Delta";
import type { RadarCard } from "@/lib/queries/radar";

/**
 * The atom of the homepage: one stock, one reason it is interesting, and the
 * facts that justify it. Never "buy this" — always "this is worth a look, here
 * is exactly why" (spec §41).
 */
const SCORE_TEXT: Record<string, string> = {
  accum: "text-accum",
  dist: "text-dist",
  watch: "text-watch",
  violet: "text-violet",
  intel: "text-intel",
  neutral: "text-ink",
};

export function SignalCard({
  card,
  tone,
  metrics,
  rank,
}: {
  card: RadarCard;
  tone: Tone;
  metrics: Array<{ label: string; value: React.ReactNode }>;
  rank?: number;
}) {
  const bar = (tone === "neutral" || tone === "intel" ? "accum" : tone) as "accum" | "dist" | "watch" | "violet";

  return (
    <Link
      href={`/stocks/${card.slug}`}
      className={cn(
        "group flex flex-col gap-2.5 rounded-lg border border-line bg-panel/60 p-3.5 transition-all",
        "hover:border-line-strong hover:bg-panel-2/70",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {rank !== undefined && <span className="tnum text-[10px] text-ink-4">{String(rank).padStart(2, "0")}</span>}
            <span className="truncate text-[13px] font-semibold tracking-tight text-ink">{card.symbol}</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-ink-4">{card.sector ?? "—"}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn("tnum text-[20px] font-semibold leading-none", SCORE_TEXT[tone])}>
            {Math.round(card.score)}
          </div>
          <div className="mt-0.5 text-[9px] uppercase tracking-wider text-ink-4">/100</div>
        </div>
      </div>

      <ScoreBar value={card.score} tone={bar} height={3} />

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {metrics.map((m) => (
          <div key={m.label} className="min-w-0">
            <div className="truncate text-[10px] uppercase tracking-wider text-ink-4">{m.label}</div>
            <div className="tnum truncate text-[12px] text-ink-2">{m.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2">
        <StageBadge stage={card.stage} />
        {card.consecutiveMonths >= 2 && (
          <Badge tone={tone === "dist" ? "dist" : "accum"}>{card.consecutiveMonths}M streak</Badge>
        )}
        {card.ownershipBreadth !== null && card.ownershipBreadth < 20 && card.buyers > 0 && (
          <Badge tone="violet">Low ownership</Badge>
        )}
      </div>
    </Link>
  );
}

export function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;
}
