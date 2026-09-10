import Link from "next/link";
import { cn } from "@/lib/util/cn";
import { Delta } from "./Delta";

export function MetricCard({
  label,
  value,
  delta,
  deltaSuffix,
  hint,
  tone = "default",
  href,
  className,
}: {
  label: string;
  value: React.ReactNode;
  delta?: number | null;
  deltaSuffix?: string;
  hint?: React.ReactNode;
  tone?: "default" | "accum" | "dist" | "watch" | "intel";
  href?: string;
  className?: string;
}) {
  const accent = {
    default: "before:bg-line-strong",
    accum: "before:bg-accum",
    dist: "before:bg-dist",
    watch: "before:bg-watch",
    intel: "before:bg-intel",
  }[tone];

  const inner = (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border border-line bg-panel/70 px-4 py-3.5",
        "before:absolute before:left-0 before:top-0 before:h-full before:w-[2px] before:content-['']",
        accent,
        href && "transition-colors hover:border-line-strong hover:bg-panel-2/70",
        className,
      )}
    >
      <div className="eyebrow truncate">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <div className="tnum text-[22px] font-semibold leading-none tracking-tight text-ink">{value}</div>
        {delta !== undefined && <Delta value={delta} suffix={deltaSuffix} digits={0} className="text-[12px]" />}
      </div>
      {hint && <div className="mt-1.5 text-[11px] leading-snug text-ink-4">{hint}</div>}
    </div>
  );

  return href ? <Link href={href}>{inner}</Link> : inner;
}
