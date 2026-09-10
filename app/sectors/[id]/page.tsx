import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Panel, PanelHeader, SectionTitle } from "@/components/ui/Panel";
import { MetricCard } from "@/components/ui/MetricCard";
import { StageBadge } from "@/components/ui/SignalBadge";
import { Delta, ScoreBar } from "@/components/ui/Delta";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { AccumulationChart, BuyersSellersChart } from "@/components/charts/Charts";
import { getLatestPeriod } from "@/lib/queries/common";
import { getSectorDetail } from "@/lib/queries/sectors";
import { fmtCr } from "@/lib/util/num";

export const dynamic = "force-dynamic";

export default async function SectorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const latest = await getLatestPeriod();
  if (!latest) notFound();
  const detail = await getSectorDetail(id, latest.periodEnd);
  if (!detail) notFound();

  const { sector, aggregate, history, drivers } = detail;
  const buying = drivers.filter((d) => d.weightChangeBps > 0);
  const selling = drivers.filter((d) => d.weightChangeBps < 0).reverse();

  return (
    <div className="space-y-6">
      <Link href="/sectors" className="inline-flex items-center gap-1.5 text-[11px] text-ink-4 transition-colors hover:text-ink-2">
        <ArrowLeft className="h-3 w-3" />
        All sectors
      </Link>

      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">{sector.macroGroup ?? "Sector"}</div>
          <h1 className="mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink">{sector.name}</h1>
          <p className="mt-2 text-[12px] text-ink-3">{drivers.length} tracked names · the stocks below are what move this sector&apos;s signal</p>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>

      <section className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <MetricCard label="Momentum" value={Math.round(aggregate?.momentumScore ?? 0)} tone="accum" hint="0-100, model-derived" />
        <MetricCard label="Avg weight" value={`${(aggregate?.aggregateWeight ?? 0).toFixed(2)}%`} hint="Per reporting fund" />
        <MetricCard
          label="Δ 1M"
          value={<Delta bps={aggregate?.weightChangeBps} className="text-[22px]" />}
          tone={(aggregate?.weightChangeBps ?? 0) >= 0 ? "accum" : "dist"}
        />
        <MetricCard label="Funds buying" value={aggregate?.fundsBuying ?? 0} tone="accum" />
        <MetricCard label="Funds selling" value={aggregate?.fundsSelling ?? 0} tone="dist" />
        <MetricCard label="Est. net flow" value={fmtCr(aggregate?.estimatedNetFlowCr)} tone="intel" hint="Weight change × AUM" />
      </section>

      <section className="grid gap-2.5 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Sector weight over time" subtitle="Average allocation across the tracked universe" />
          <div className="p-2"><AccumulationChart data={history} /></div>
        </Panel>
        <Panel>
          <PanelHeader title="Funds adding vs reducing" subtitle="Participation each month" />
          <div className="p-2"><BuyersSellersChart data={history} /></div>
        </Panel>
      </section>

      <section className="grid gap-2.5 xl:grid-cols-2">
        <div>
          <SectionTitle hint={`${buying.length} names`}>Driving the buying</SectionTitle>
          <Panel><DriverTable rows={buying.slice(0, 14)} /></Panel>
        </div>
        <div>
          <SectionTitle hint={`${selling.length} names`}>Driving the selling</SectionTitle>
          <Panel><DriverTable rows={selling.slice(0, 14)} /></Panel>
        </div>
      </section>
    </div>
  );
}

function DriverTable({
  rows,
}: {
  rows: Array<{
    symbol: string; slug: string; owners: number; buyers: number; sellers: number;
    initiations: number; exits: number; weightChangeBps: number; accumulationScore: number | null; stage: string | null;
  }>;
}) {
  if (!rows.length) return <div className="px-4 py-8 text-center text-[12px] text-ink-4">No names on this side this month</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px]">
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
            <th className="px-4 py-2 text-left font-medium">Stock</th>
            <th className="px-3 py-2 text-right font-medium">Owners</th>
            <th className="px-3 py-2 text-right font-medium">Buy / Sell</th>
            <th className="px-3 py-2 text-right font-medium">Δ Weight</th>
            <th className="px-3 py-2 text-right font-medium">Score</th>
            <th className="px-4 py-2 text-left font-medium">Stage</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.slug} className="border-b border-line/50 last:border-0 hover:bg-panel-2/60">
              <td className="px-4 py-2">
                <Link href={`/stocks/${r.slug}`} className="text-[12px] text-ink-2 transition-colors hover:text-ink">{r.symbol}</Link>
              </td>
              <td className="tnum px-3 py-2 text-right text-[12px] text-ink-3">{r.owners}</td>
              <td className="tnum px-3 py-2 text-right text-[12px]">
                <span className="text-accum">{r.buyers}</span>
                <span className="text-ink-4"> / </span>
                <span className="text-dist">{r.sellers}</span>
              </td>
              <td className="px-3 py-2 text-right"><Delta bps={r.weightChangeBps} /></td>
              <td className="px-3 py-2 text-right">
                <div className="flex items-center justify-end gap-2">
                  <ScoreBar value={r.accumulationScore} className="w-10" height={3} />
                  <span className="tnum text-[12px] text-ink-2">{Math.round(r.accumulationScore ?? 0)}</span>
                </div>
              </td>
              <td className="px-4 py-2"><StageBadge stage={r.stage} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
