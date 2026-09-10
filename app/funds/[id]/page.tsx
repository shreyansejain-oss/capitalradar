import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Panel, PanelHeader, SectionTitle } from "@/components/ui/Panel";
import { MetricCard } from "@/components/ui/MetricCard";
import { PositionBadge } from "@/components/ui/SignalBadge";
import { Delta, ScoreBar } from "@/components/ui/Delta";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { PriceVsAccumulationChart } from "@/components/charts/Charts";
import { getLatestPeriod } from "@/lib/queries/common";
import { getFundDetail } from "@/lib/queries/funds";
import { fmtCr, fmtPct } from "@/lib/util/num";
import { fmtDate, fmtMonth } from "@/lib/util/date";

export const dynamic = "force-dynamic";

export default async function FundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const latest = await getLatestPeriod();
  if (!latest) notFound();
  const detail = await getFundDetail(id, latest.periodEnd);
  if (!detail) notFound();

  const { fund, snapshot, holdings, buys, sells, sectorExposure, navSeries } = detail;
  const quality = fund.qualityScores[0];
  const perf = fund.performances[0];
  const top10 = holdings.slice(0, 10).reduce((a, h) => a + h.portfolioWeight, 0);

  return (
    <div className="space-y-6">
      <Link href="/funds" className="inline-flex items-center gap-1.5 text-[11px] text-ink-4 transition-colors hover:text-ink-2">
        <ArrowLeft className="h-3 w-3" />
        All funds
      </Link>

      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">{fund.house.name} · {fund.category.replace(/_/g, " ")}</div>
          <h1 className="mt-1.5 text-[28px] font-semibold leading-tight tracking-[-0.025em] text-ink">{fund.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
            {fund.tenures.map((t) => (
              <Link key={t.id} href={`/managers/${t.manager.slug}`} className="text-intel transition-colors hover:text-ink">
                {t.manager.name}
              </Link>
            ))}
            {fund.inceptionDate && <span>Inception {fmtDate(fund.inceptionDate)}</span>}
            {fund.benchmark && <span className="text-ink-4">vs {fund.benchmark}</span>}
            {fund.amfiSchemeCode && <span className="tnum text-ink-4">AMFI {fund.amfiSchemeCode}</span>}
          </div>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>

      <section className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-7">
        <MetricCard label="Quality score" value={quality ? Math.round(quality.score) : "—"} tone="accum" hint={quality ? `Confidence ${(quality.confidence * 100).toFixed(0)}%` : "Insufficient history"} />
        <MetricCard label="AUM" value={fmtCr(fund.aumCr)} />
        <MetricCard label="3Y alpha" value={perf?.alpha3y === null || perf?.alpha3y === undefined ? "—" : `${perf.alpha3y >= 0 ? "+" : ""}${perf.alpha3y.toFixed(1)}%`} tone={(perf?.alpha3y ?? 0) >= 0 ? "accum" : "dist"} />
        <MetricCard label="Downside capture" value={perf?.downsideCapture ? `${perf.downsideCapture.toFixed(0)}%` : "—"} hint="Below 100 is protective" />
        <MetricCard label="Holdings" value={snapshot?.holdingsCount ?? "—"} hint={`Equity ${fmtPct(snapshot?.equityWeightSum, 1)}`} />
        <MetricCard label="Top 10 weight" value={fmtPct(top10, 1)} tone="intel" hint="Concentration" />
        <MetricCard label="Activity" value={buys.length + sells.length} hint={`${buys.length} buys / ${sells.length} sells`} tone="watch" />
      </section>

      <section className="grid gap-2.5 lg:grid-cols-[2fr_1fr]">
        <Panel>
          <PanelHeader title="NAV history" subtitle="Month-end NAV — the series every alpha figure is computed from" />
          <div className="p-2"><PriceVsAccumulationChart data={navSeries} height={200} /></div>
        </Panel>
        <Panel>
          <PanelHeader title="Sector exposure" subtitle={fmtMonth(latest.periodEnd)} />
          <div className="max-h-[240px] space-y-1.5 overflow-y-auto p-3">
            {sectorExposure.slice(0, 14).map((s) => (
              <div key={s.id} className="flex items-center gap-2">
                <Link href={`/sectors/${s.sectorId}`} className="w-[112px] shrink-0 truncate text-[11px] text-ink-3 hover:text-ink">
                  {s.sector.name}
                </Link>
                <ScoreBar value={s.weight} max={Math.max(...sectorExposure.map((x) => x.weight))} tone="intel" className="flex-1" height={4} />
                <span className="tnum w-11 shrink-0 text-right text-[11px] text-ink-2">{s.weight.toFixed(1)}%</span>
                <span className="w-[62px] shrink-0 text-right"><Delta bps={s.weightChangeBps} className="text-[10px]" /></span>
              </div>
            ))}
          </div>
        </Panel>
      </section>

      <section className="grid gap-2.5 xl:grid-cols-2">
        <div>
          <SectionTitle hint={`${buys.length} positions`}>What this fund bought</SectionTitle>
          <Panel><TxTable rows={buys.slice(0, 14)} /></Panel>
        </div>
        <div>
          <SectionTitle hint={`${sells.length} positions`}>What this fund sold</SectionTitle>
          <Panel><TxTable rows={sells.slice(0, 14)} /></Panel>
        </div>
      </section>

      <section>
        <SectionTitle hint={`${holdings.length} equity positions`}>Full portfolio</SectionTitle>
        <Panel>
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full min-w-[640px]">
              <thead className="sticky top-0 bg-panel">
                <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
                  <th className="px-4 py-2 text-left font-medium">Stock</th>
                  <th className="px-3 py-2 text-left font-medium">Sector</th>
                  <th className="px-3 py-2 text-right font-medium">Weight</th>
                  <th className="px-3 py-2 text-right font-medium">Prev</th>
                  <th className="px-3 py-2 text-right font-medium">Δ</th>
                  <th className="px-3 py-2 text-right font-medium">Value</th>
                  <th className="px-4 py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {holdings.map((h) => (
                  <tr key={h.id} className="border-b border-line/50 last:border-0 hover:bg-panel-2/60">
                    <td className="px-4 py-1.5">
                      <Link href={`/stocks/${h.stock?.slug}`} className="text-[12px] text-ink-2 transition-colors hover:text-ink">
                        {h.stock?.nseSymbol ?? h.rawName}
                      </Link>
                    </td>
                    <td className="px-3 py-1.5 text-[11px] text-ink-4">{h.stock?.sector?.name ?? "—"}</td>
                    <td className="tnum px-3 py-1.5 text-right text-[12px] text-ink">{fmtPct(h.portfolioWeight)}</td>
                    <td className="tnum px-3 py-1.5 text-right text-[12px] text-ink-4">{h.previousWeight === null ? "—" : fmtPct(h.previousWeight)}</td>
                    <td className="px-3 py-1.5 text-right"><Delta bps={h.weightChange === null ? null : h.weightChange * 100} className="text-[11px]" /></td>
                    <td className="tnum px-3 py-1.5 text-right text-[11px] text-ink-3">{fmtCr(h.marketValueCr)}</td>
                    <td className="px-4 py-1.5 text-right"><PositionBadge status={h.positionStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </section>
    </div>
  );
}

function TxTable({
  rows,
}: {
  rows: Array<{
    id: string; status: string; previousWeight: number; currentWeight: number; weightChangeBps: number;
    estimatedFlowCr: number | null; stock: { name: string; nseSymbol: string | null; slug: string };
  }>;
}) {
  if (!rows.length) return <div className="px-4 py-8 text-center text-[12px] text-ink-4">No activity this month</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[440px]">
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
            <th className="px-4 py-2 text-left font-medium">Stock</th>
            <th className="px-3 py-2 text-right font-medium">Prev</th>
            <th className="px-3 py-2 text-right font-medium">Now</th>
            <th className="px-3 py-2 text-right font-medium">Δ</th>
            <th className="px-3 py-2 text-right font-medium">Est. flow</th>
            <th className="px-4 py-2 text-right font-medium">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className="border-b border-line/50 last:border-0 hover:bg-panel-2/60">
              <td className="px-4 py-1.5">
                <Link href={`/stocks/${t.stock.slug}`} className="text-[12px] text-ink-2 transition-colors hover:text-ink">
                  {t.stock.nseSymbol ?? t.stock.name}
                </Link>
              </td>
              <td className="tnum px-3 py-1.5 text-right text-[12px] text-ink-4">{fmtPct(t.previousWeight)}</td>
              <td className="tnum px-3 py-1.5 text-right text-[12px] text-ink">{fmtPct(t.currentWeight)}</td>
              <td className="px-3 py-1.5 text-right"><Delta bps={t.weightChangeBps} /></td>
              <td className="tnum px-3 py-1.5 text-right text-[11px] text-ink-3">{fmtCr(t.estimatedFlowCr)}</td>
              <td className="px-4 py-1.5 text-right"><PositionBadge status={t.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
