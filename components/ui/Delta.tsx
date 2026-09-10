import { cn } from "@/lib/util/cn";
import { fmtBps } from "@/lib/util/num";

/** Signed numeric with semantic colour. The single most repeated atom here. */
export function Delta({
  bps,
  value,
  suffix,
  digits = 2,
  className,
  neutralBelow = 0,
}: {
  bps?: number | null;
  value?: number | null;
  suffix?: string;
  digits?: number;
  className?: string;
  neutralBelow?: number;
}) {
  const raw = bps ?? value ?? null;
  if (raw === null || raw === undefined || Number.isNaN(raw)) {
    return <span className={cn("tnum text-ink-4", className)}>—</span>;
  }
  const isNeutral = Math.abs(raw) <= neutralBelow;
  const tone = isNeutral ? "text-ink-3" : raw > 0 ? "text-accum" : "text-dist";
  const text = bps !== undefined && bps !== null ? fmtBps(bps) : `${raw > 0 ? "+" : ""}${raw.toFixed(digits)}${suffix ?? ""}`;
  return <span className={cn("tnum font-medium", tone, className)}>{text}</span>;
}

/** Horizontal bar used in ranked lists and the sector momentum map. */
export function ScoreBar({
  value,
  max = 100,
  tone = "accum",
  className,
  height = 4,
}: {
  value: number | null | undefined;
  max?: number;
  tone?: "accum" | "dist" | "watch" | "intel" | "violet";
  className?: string;
  height?: number;
}) {
  const pct = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  const bg = {
    accum: "bg-accum", dist: "bg-dist", watch: "bg-watch", intel: "bg-intel", violet: "bg-violet",
  }[tone];
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-panel-2", className)} style={{ height }}>
      <div className={cn("h-full rounded-full transition-[width] duration-500", bg)} style={{ width: `${pct}%` }} />
    </div>
  );
}
