import Link from "next/link";
import { cn } from "@/lib/util/cn";
import { Delta } from "@/components/ui/Delta";

type Row = {
  sectorId: string;
  name: string;
  momentumScore: number | null;
  weightChangeBps: number;
  fundsBuying: number;
  fundsSelling: number;
};

/**
 * SECTOR MOMENTUM MAP (spec §12). A ranked bar map rather than a treemap: the
 * question is "where is capital rotating, and by how much", which reads far
 * faster as a sorted bar than as nested rectangles.
 */
export function SectorMomentumMap({ rows }: { rows: Row[] }) {
  const max = Math.max(...rows.map((r) => r.momentumScore ?? 0), 1);

  return (
    <div className="divide-y divide-line/60">
      {rows.map((r) => {
        const score = r.momentumScore ?? 0;
        const pct = (score / max) * 100;
        const positive = r.weightChangeBps >= 0;
        return (
          <Link
            key={r.sectorId}
            href={`/sectors/${r.sectorId}`}
            className="group flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-panel-2/60"
          >
            <div className="w-[124px] shrink-0 truncate text-[12px] text-ink-2 group-hover:text-ink">{r.name}</div>
            <div className="relative h-4 flex-1 overflow-hidden rounded-sm bg-panel-2">
              <div
                className={cn("h-full rounded-sm transition-[width] duration-700", positive ? "bg-accum/70" : "bg-dist/70")}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="tnum w-9 shrink-0 text-right text-[12px] font-medium text-ink">{Math.round(score)}</div>
            <div className="w-[74px] shrink-0 text-right">
              <Delta bps={r.weightChangeBps} className="text-[11px]" />
            </div>
            <div className="tnum hidden w-[84px] shrink-0 text-right text-[11px] text-ink-4 lg:block">
              {r.fundsBuying}↑ / {r.fundsSelling}↓
            </div>
          </Link>
        );
      })}
    </div>
  );
}
