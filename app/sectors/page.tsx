import Link from "next/link";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { EmptyState } from "@/components/ui/States";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { Delta } from "@/components/ui/Delta";
import { SectorMomentumMap } from "@/components/radar/SectorMomentumMap";
import { getLatestPeriod } from "@/lib/queries/common";
import { getSectorTable } from "@/lib/queries/sectors";
import { fmtCr } from "@/lib/util/num";

export const dynamic = "force-dynamic";

export default async function SectorsPage() {
  const latest = await getLatestPeriod();
  if (!latest) return <EmptyState title="No data" />;
  const rows = await getSectorTable(latest.periodEnd);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">Sectors</div>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.025em] text-ink">Sector rotation</h1>
          <p className="mt-2 max-w-2xl text-[12px] text-ink-3">
            Where capital is moving at sector level. Momentum blends the 1M weight change, the 3M and 6M trend, net fund
            participation and breadth — so one fund&apos;s outsized bet cannot masquerade as a rotation.
          </p>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>

      <Panel>
        <PanelHeader title="Sector momentum map" subtitle="Click any sector for the stocks driving the signal" />
        <SectorMomentumMap rows={rows.map((r) => ({ sectorId: r.id, name: r.name, momentumScore: r.momentumScore, weightChangeBps: r.weightChangeBps, fundsBuying: r.fundsBuying, fundsSelling: r.fundsSelling }))} />
      </Panel>

      <Panel>
        <PanelHeader title="Sector detail" subtitle="Buying, selling, net flow and multi-period trend" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead>
              <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
                <th className="px-4 py-2 text-left font-medium">Sector</th>
                <th className="px-3 py-2 text-right font-medium">Avg weight</th>
                <th className="px-3 py-2 text-right font-medium">Δ 1M</th>
                <th className="px-3 py-2 text-right font-medium">3M</th>
                <th className="px-3 py-2 text-right font-medium">6M</th>
                <th className="px-3 py-2 text-right font-medium">12M</th>
                <th className="px-3 py-2 text-right font-medium">Buying</th>
                <th className="px-3 py-2 text-right font-medium">Selling</th>
                <th className="px-3 py-2 text-right font-medium">Net flow</th>
                <th className="px-4 py-2 text-right font-medium">Momentum</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line/50 last:border-0 hover:bg-panel-2/60">
                  <td className="px-4 py-2">
                    <Link href={`/sectors/${r.id}`} className="text-[12px] text-ink-2 transition-colors hover:text-ink">
                      {r.name}
                    </Link>
                    <div className="text-[10px] text-ink-4">{r.macroGroup ?? ""}</div>
                  </td>
                  <td className="tnum px-3 py-2 text-right text-[12px] text-ink">{r.aggregateWeight.toFixed(2)}%</td>
                  <td className="px-3 py-2 text-right"><Delta bps={r.weightChangeBps} /></td>
                  <td className="px-3 py-2 text-right"><Delta bps={r.trend3mBps} className="text-[11px]" /></td>
                  <td className="px-3 py-2 text-right"><Delta bps={r.trend6mBps} className="text-[11px]" /></td>
                  <td className="px-3 py-2 text-right"><Delta bps={r.trend12mBps} className="text-[11px]" /></td>
                  <td className="tnum px-3 py-2 text-right text-[12px] text-accum">{r.fundsBuying}</td>
                  <td className="tnum px-3 py-2 text-right text-[12px] text-dist">{r.fundsSelling}</td>
                  <td className="tnum px-3 py-2 text-right text-[12px] text-ink-3">{fmtCr(r.estimatedNetFlowCr)}</td>
                  <td className="tnum px-4 py-2 text-right text-[12px] font-medium text-ink">{Math.round(r.momentumScore ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
