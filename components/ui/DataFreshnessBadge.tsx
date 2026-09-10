import { cn } from "@/lib/util/cn";
import { fmtDateTime, fmtMonth } from "@/lib/util/date";

/**
 * Spec §25: every page states what it is showing and when the data behind it
 * was last updated. Freshness is a first-class UI element, not a footnote.
 */
export function DataFreshnessBadge({
  periodEnd,
  updatedAt,
  label = "Portfolio data",
  className,
}: {
  periodEnd?: Date | string | null;
  updatedAt?: Date | string | null;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-4", className)}>
      <span className="inline-flex items-center gap-1.5">
        <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accum" />
        <span className="uppercase tracking-wider">{label}</span>
      </span>
      {periodEnd && (
        <span>
          Period <span className="tnum text-ink-2">{fmtMonth(periodEnd)}</span>
        </span>
      )}
      {updatedAt && (
        <span>
          Updated <span className="tnum text-ink-2">{fmtDateTime(updatedAt)}</span>
        </span>
      )}
    </div>
  );
}
