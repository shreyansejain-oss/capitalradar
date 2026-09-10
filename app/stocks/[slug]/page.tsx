import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Panel, PanelHeader, SectionTitle } from "@/components/ui/Panel";
import { MetricCard } from "@/components/ui/MetricCard";
import { Badge, PositionBadge, SIGNAL_META, STAGE_META, StageBadge } from "@/components/ui/SignalBadge";
import { Delta, ScoreBar } from "@/components/ui/Delta";
import { ScoreBreakdown, type BreakdownData } from "@/components/ui/ScoreBreakdown";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { EmptyState } from "@/components/ui/States";
import { AccumulationChart, BuyersSellersChart, ConvictionGauge, OwnershipChart, PriceVsAccumulationChart } from "@/components/charts/Charts";
import { getLatestPeriod } from "@/lib/queries/common";
import {
  getLatestPrice,
  getSectorPeers,
  getStockActivity,
  getStockBySlug,
  getStockHistory,
  getStockSignals,
  getStockStat,
  getTopHolders,
} from "@/lib/queries/stocks";
import { fmtBps, fmtCr, fmtInr, fmtPct } from "@/lib/util/num";
import { fmtMonth } from "@/lib/util/date";

export const dynamic = "force-dynamic";

export default async function StockPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [stock, latest] = await Promise.all([getStockBySlug(slug), getLatestPeriod()]);
  if (!stock || !latest) notFound();

  const periodEnd = latest.periodEnd;
  const [stat, history, activity, holders, signals, peers, price] = await Promise.all([
    getStockStat(stock.id, periodEnd),
    getStockHistory(stock.id),
    getStockActivity(stock.id, periodEnd),
    getTopHolders(stock.id, periodEnd),
    getStockSignals(stock.id, periodEnd),
    getSectorPeers(stock.sectorId, periodEnd, stock.id),
    getLatestPrice(stock.id),
  ]);

  if (!stat) {
    return <EmptyState title={`No ownership data for ${stock.name}`} description="No tracked fund reported a position in this security for the latest period." />;
  }

  const breakdowns = (stat.scoreBreakdown ?? {}) as Record<string, BreakdownData | undefined>;
  const stageMeta = stat.stage ? STAGE_META[stat.stage] : null;

  return (
    <div className="space-y-7">
      <Link href="/stocks" className="inline-flex items-center gap-1.5 text-[11px] text-ink-4 transition-colors hover:text-ink-2">
        <ArrowLeft className="h-3 w-3" />
        All stocks
      </Link>

      {/* ---------------------------------------------------------- header */}
      <header className="fade-up flex flex-col gap-4 border-b border-line pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[30px] font-semibold leading-none tracking-[-0.03em] text-ink">{stock.nseSymbol ?? stock.name}</h1>
            <StageBadge stage={stat.stage} />
            {signals.map((s) => (
              <Badge key={s.id} tone={SIGNAL_META[s.type]?.tone ?? "neutral"}>
                {SIGNAL_META[s.type]?.icon} {SIGNAL_META[s.type]?.label ?? s.type}
              </Badge>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
            <span>{stock.name}</span>
            {stock.sector && (
              <Link href={`/sectors/${stock.sectorId}`} className="text-intel transition-colors hover:text-ink">
                {stock.sector.name}
              </Link>
            )}
            {stock.marketCapCr && <span className="tnum">Mkt cap {fmtCr(stock.marketCapCr)}</span>}
            {stock.marketCapBand && <span className="text-ink-4">{stock.marketCapBand} cap</span>}
            {stock.isin && <span className="tnum text-ink-4">{stock.isin}</span>}
          </div>
          {stageMeta && <div className="mt-2 text-[12px] text-ink-3">{stageMeta.blurb}</div>}
        </div>
        <div className="flex flex-col items-start gap-2 lg:items-end">
          {price && (
            <div className="text-right">
              <div className="tnum text-[22px] font-semibold leading-none text-ink">{fmtInr(price.close)}</div>
              <div className="text-[10px] uppercase tracking-wider text-ink-4">Last close</div>
            </div>
          )}
          <DataFreshnessBadge periodEnd={periodEnd} updatedAt={latest.updatedAt} />
        </div>
      </header>

      {/* ------------------------------------------------------- headline row */}
      <section className="fade-up grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <MetricCard label="MF ownership" value={`${stat.owners}`} hint={`${stat.ownershipBreadth?.toFixed(0)}% of the tracked universe`} tone="intel" />
        <MetricCard
          label="Monthly Δ weight"
          value={<Delta bps={stat.aggregateWeightChangeBps} className="text-[22px]" />}
          hint="Average across reporting funds"
          tone={stat.aggregateWeightChangeBps >= 0 ? "accum" : "dist"}
        />
        <MetricCard label="MF accumulation" value={`${Math.round(stat.accumulationScore ?? 0)}`} hint="0–100, model-derived" tone="accum" />
        <MetricCard label="Smart money" value={`${Math.round(stat.smartMoneyScore ?? 0)}`} hint="Quality-weighted conviction" tone="accum" />
        <MetricCard label="Crowding" value={`${Math.round(stat.crowdingScore ?? 0)}`} hint="Higher = more consensus" tone="watch" />
        <MetricCard
          label="Early signal"
          value={`${Math.round(stat.earlySignalScore ?? 0)}`}
          hint={stat.consecutiveAccumulationMonths ? `${stat.consecutiveAccumulationMonths}M accumulation streak` : "No active streak"}
          tone="intel"
        />
      </section>

      {/* ------------------------------------------------------------- WHY? */}
      {signals.length > 0 && (
        <section className="fade-up">
          <SectionTitle hint="Every claim below is a fact counted from disclosed portfolios">Why is this on the radar?</SectionTitle>
          <div className="grid gap-2.5 lg:grid-cols-2">
            {signals.map((s) => {
              const evidence = (s.evidence ?? []) as Array<{ label: string; value: string; source: string }>;
              const meta = SIGNAL_META[s.type];
              return (
                <Panel key={s.id}>
                  <PanelHeader
                    title={
                      <span className="flex items-center gap-2">
                        {meta?.icon} {meta?.label ?? s.type}
                        <Badge tone={meta?.tone ?? "neutral"}>{s.strength}</Badge>
                      </span>
                    }
                    subtitle={s.headline}
                    action={<span className="tnum text-[16px] font-semibold text-ink">{Math.round(s.score)}</span>}
                  />
                  <div className="divide-y divide-line/60">
                    {evidence.map((e, i) => (
                      <div key={i} className="flex items-baseline justify-between gap-3 px-4 py-1.5">
                        <span className="text-[12px] text-ink-3">{e.label}</span>
                        <span className="tnum text-[12px] font-medium text-ink">{e.value}</span>
                        <span className="hidden shrink-0 text-[10px] text-ink-4 lg:block">{e.source}</span>
                      </div>
                    ))}
                  </div>
                </Panel>
              );
            })}
          </div>
        </section>
      )}

      {/* ----------------------------------------------------------- charts */}
      <section className="fade-up grid gap-2.5 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="MF ownership over time" subtitle="Number of tracked funds holding the stock" />
          <div className="p-2"><OwnershipChart data={history} /></div>
        </Panel>
        <Panel>
          <PanelHeader title="Aggregate weight & monthly change" subtitle="Average portfolio weight across the universe" />
          <div className="p-2"><AccumulationChart data={history} /></div>
        </Panel>
        <Panel>
          <PanelHeader title="Buyers vs sellers" subtitle="Funds increasing above the line, reducing below" />
          <div className="p-2"><BuyersSellersChart data={history} /></div>
        </Panel>
        <Panel>
          <PanelHeader title="Price vs accumulation" subtitle="Did institutional buying lead or follow the price?" />
          <div className="p-2"><PriceVsAccumulationChart data={history} /></div>
        </Panel>
      </section>

      {/* ------------------------------------------------ score methodology */}
      <section className="fade-up">
        <SectionTitle hint="Model-derived scores, shown with their full arithmetic">Score methodology</SectionTitle>
        <div className="grid gap-2.5 lg:grid-cols-3">
          {breakdowns.accumulation && <ScoreBreakdown title="MF Accumulation Score" data={breakdowns.accumulation} tone="accum" />}
          {breakdowns.smartMoney && <ScoreBreakdown title="Smart Money Conviction" data={breakdowns.smartMoney} tone="violet" />}
          {breakdowns.consensus && <ScoreBreakdown title="MF Consensus Score" data={breakdowns.consensus} tone="intel" />}
        </div>
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <Panel className="flex items-center justify-center py-3">
            <ConvictionGauge value={stat.accumulationScore ?? 0} label="Accumulation" />
          </Panel>
          <Panel className="flex items-center justify-center py-3">
            <ConvictionGauge value={stat.smartMoneyScore ?? 0} label="Smart money" />
          </Panel>
          <Panel className="flex items-center justify-center py-3">
            <ConvictionGauge value={stat.consensusScore ?? 0} label="Consensus" />
          </Panel>
          <Panel className="flex items-center justify-center py-3">
            <ConvictionGauge value={stat.crowdingScore ?? 0} label="Crowding" />
          </Panel>
          <Panel className="flex items-center justify-center py-3">
            <ConvictionGauge value={stat.disagreementScore ?? 0} label="Disagreement" />
          </Panel>
          <Panel className="flex items-center justify-center py-3">
            <ConvictionGauge value={stat.earlySignalScore ?? 0} label="Early signal" />
          </Panel>
        </div>
      </section>

      {/* -------------------------------------------------- who is buying? */}
      <section className="fade-up grid gap-2.5 xl:grid-cols-2">
        <Panel>
          <PanelHeader
            title="Top buyers this month"
            subtitle={`${activity.buyers.length} funds increased or initiated in ${fmtMonth(periodEnd)}`}
          />
          <ActivityTable rows={activity.buyers} tone="accum" />
        </Panel>
        <Panel>
          <PanelHeader
            title="Top sellers this month"
            subtitle={`${activity.sellers.length} funds reduced or exited in ${fmtMonth(periodEnd)}`}
          />
          <ActivityTable rows={activity.sellers} tone="dist" />
        </Panel>
      </section>

      {/* --------------------------------------------- holders + sector peers */}
      <section className="fade-up grid gap-2.5 xl:grid-cols-[1.5fr_1fr]">
        <Panel>
          <PanelHeader title="Largest holders" subtitle="By portfolio weight in the latest disclosed month" />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
                  <th className="px-4 py-2 text-left font-medium">Fund</th>
                  <th className="px-3 py-2 text-right font-medium">Weight</th>
                  <th className="px-3 py-2 text-right font-medium">Prev</th>
                  <th className="px-3 py-2 text-right font-medium">Δ</th>
                  <th className="px-3 py-2 text-right font-medium">Value</th>
                  <th className="px-4 py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {holders.map((h) => (
                  <tr key={h.fundId} className="border-b border-line/50 last:border-0 hover:bg-panel-2/60">
                    <td className="px-4 py-2">
                      <Link href={`/funds/${h.fundId}`} className="text-[12px] text-ink-2 transition-colors hover:text-ink">
                        {h.shortName}
                      </Link>
                      <div className="text-[10px] text-ink-4">{h.house} · {h.category.replace(/_/g, " ")}</div>
                    </td>
                    <td className="tnum px-3 py-2 text-right text-[12px] text-ink">{fmtPct(h.weight)}</td>
                    <td className="tnum px-3 py-2 text-right text-[12px] text-ink-4">{h.previousWeight === null ? "—" : fmtPct(h.previousWeight)}</td>
                    <td className="px-3 py-2 text-right"><Delta bps={h.weightChange === null ? null : h.weightChange * 100} /></td>
                    <td className="tnum px-3 py-2 text-right text-[12px] text-ink-3">{fmtCr(h.marketValueCr)}</td>
                    <td className="px-4 py-2 text-right"><PositionBadge status={h.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Sector comparison" subtitle={stock.sector?.name ?? "Peers"} />
          <div className="divide-y divide-line/60">
            {peers.map((p) => (
              <Link key={p.slug} href={`/stocks/${p.slug}`} className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-panel-2/60">
                <span className="w-[86px] shrink-0 truncate text-[12px] text-ink-2">{p.symbol}</span>
                <ScoreBar value={p.accumulationScore} tone="accum" className="flex-1" height={3} />
                <span className="tnum w-8 shrink-0 text-right text-[11px] text-ink-3">{Math.round(p.accumulationScore ?? 0)}</span>
                <span className="w-[68px] shrink-0 text-right"><Delta bps={p.weightChangeBps} className="text-[11px]" /></span>
              </Link>
            ))}
            {peers.length === 0 && <div className="px-4 py-6 text-center text-[12px] text-ink-4">No sector peers tracked</div>}
          </div>
        </Panel>
      </section>
    </div>
  );
}

function ActivityTable({
  rows,
  tone,
}: {
  rows: Array<{
    fundId: string; shortName: string; house: string; category: string; quality: number | null;
    previousWeight: number; currentWeight: number; weightChangeBps: number; estimatedFlowCr: number | null; status: string;
  }>;
  tone: "accum" | "dist";
}) {
  if (!rows.length) return <div className="px-4 py-8 text-center text-[12px] text-ink-4">No activity this month</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px]">
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
            <th className="px-4 py-2 text-left font-medium">Fund</th>
            <th className="px-3 py-2 text-right font-medium">Prev</th>
            <th className="px-3 py-2 text-right font-medium">Now</th>
            <th className="px-3 py-2 text-right font-medium">Change</th>
            <th className="px-3 py-2 text-right font-medium">Est. flow</th>
            <th className="px-4 py-2 text-right font-medium">Quality</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 12).map((r) => (
            <tr key={r.fundId} className="border-b border-line/50 last:border-0 hover:bg-panel-2/60">
              <td className="px-4 py-2">
                <Link href={`/funds/${r.fundId}`} className="text-[12px] text-ink-2 transition-colors hover:text-ink">
                  {r.shortName}
                </Link>
                <div className="flex items-center gap-1.5 text-[10px] text-ink-4">
                  {r.house}
                  {r.status === "INITIATED" && <Badge tone="violet">New</Badge>}
                  {r.status === "EXITED" && <Badge tone="dist">Exited</Badge>}
                </div>
              </td>
              <td className="tnum px-3 py-2 text-right text-[12px] text-ink-4">{fmtPct(r.previousWeight)}</td>
              <td className="tnum px-3 py-2 text-right text-[12px] text-ink">{fmtPct(r.currentWeight)}</td>
              <td className="px-3 py-2 text-right"><Delta bps={r.weightChangeBps} /></td>
              <td className="tnum px-3 py-2 text-right text-[12px] text-ink-3">{r.estimatedFlowCr === null ? "—" : fmtCr(r.estimatedFlowCr)}</td>
              <td className="px-4 py-2 text-right">
                {r.quality === null ? (
                  <span className="text-ink-4">—</span>
                ) : (
                  <span className="tnum text-[12px] text-ink-2">{Math.round(r.quality)}/100</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
