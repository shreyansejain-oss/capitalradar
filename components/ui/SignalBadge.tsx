import { cn } from "@/lib/util/cn";

export type Tone = "accum" | "dist" | "watch" | "intel" | "violet" | "neutral";

const TONE: Record<Tone, string> = {
  accum: "border-accum/30 bg-accum/10 text-accum",
  dist: "border-dist/30 bg-dist/10 text-dist",
  watch: "border-watch/30 bg-watch/10 text-watch",
  intel: "border-intel/30 bg-intel/10 text-intel",
  violet: "border-violet/30 bg-violet/10 text-violet",
  neutral: "border-line-strong bg-panel-2 text-ink-2",
};

export function Badge({
  tone = "neutral",
  children,
  className,
  dot,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Lifecycle stages, in progression order, each with a fixed semantic colour. */
export const STAGE_META: Record<string, { label: string; tone: Tone; order: number; blurb: string }> = {
  DISCOVERY: { label: "Discovery", tone: "neutral", order: 0, blurb: "Barely owned by the tracked universe" },
  HELD: { label: "Held", tone: "neutral", order: 1, blurb: "Owned, but no meaningful buying or selling this month" },
  EARLY_ACCUMULATION: { label: "Early accumulation", tone: "accum", order: 1, blurb: "Funds building before consensus" },
  ACCELERATING_CONVICTION: { label: "Accelerating", tone: "accum", order: 2, blurb: "Multi-month build, widening participation" },
  CONSENSUS: { label: "Consensus", tone: "intel", order: 3, blurb: "Widely held across the universe" },
  CROWDED: { label: "Crowded", tone: "watch", order: 4, blurb: "Very widely held — late-stage positioning" },
  DISTRIBUTION: { label: "Distribution", tone: "dist", order: 5, blurb: "Funds reducing and exiting" },
};

export function StageBadge({ stage, className }: { stage: string | null; className?: string }) {
  if (!stage) return <span className="text-ink-4">—</span>;
  const meta = STAGE_META[stage] ?? { label: stage, tone: "neutral" as Tone };
  return (
    <Badge tone={meta.tone} className={className} dot>
      {meta.label}
    </Badge>
  );
}

export const SIGNAL_META: Record<string, { label: string; tone: Tone; icon: string }> = {
  STRONG_ACCUMULATION: { label: "Strong accumulation", tone: "accum", icon: "🔥" },
  DISTRIBUTION: { label: "Distribution", tone: "dist", icon: "⚠️" },
  EARLY_SIGNAL: { label: "Early signal", tone: "violet", icon: "👀" },
  DISAGREEMENT: { label: "Disagreement", tone: "watch", icon: "⚔️" },
  CROWDING: { label: "Crowded", tone: "watch", icon: "🧊" },
  NEW_CONVICTION: { label: "New conviction", tone: "accum", icon: "✨" },
  SECTOR_ROTATION: { label: "Sector rotation", tone: "intel", icon: "🔄" },
};

export function PositionBadge({ status }: { status: string | null }) {
  if (!status) return <span className="text-ink-4">—</span>;
  const map: Record<string, { label: string; tone: Tone }> = {
    INITIATED: { label: "Initiated", tone: "violet" },
    ADDED: { label: "Added", tone: "accum" },
    UNCHANGED: { label: "Held", tone: "neutral" },
    REDUCED: { label: "Reduced", tone: "dist" },
    EXITED: { label: "Exited", tone: "dist" },
  };
  const m = map[status] ?? { label: status, tone: "neutral" as Tone };
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
