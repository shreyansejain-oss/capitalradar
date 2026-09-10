import Link from "next/link";
import { ArrowUpRight, Flame, Eye, Swords, TriangleAlert } from "lucide-react";
import { Panel, PanelHeader, SectionTitle } from "@/components/ui/Panel";
import { MetricCard } from "@/components/ui/MetricCard";
import { EmptyState } from "@/components/ui/States";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { Delta } from "@/components/ui/Delta";
import { CardGrid, SignalCard } from "@/components/radar/SignalCard";
import { SectorMomentumMap } from "@/components/radar/SectorMomentumMap";
import { getLatestPeriod, getMarketPulse } from "@/lib/queries/common";
import {
  getDisagreements,
  getEarlySignals,
  getSectorRotation,
  getTopAccumulation,
  getTopDistribution,
} from "@/lib/queries/radar";
import { fmtBps, fmtCr, fmtIndian } from "@/lib/util/num";
import { fmtMonth } from "@/lib/util/date";

export const dynamic = "force-dynamic";

export default async function RadarPage() {
  const latest = await getLatestPeriod();

  if (!latest) {
    return (
      <EmptyState
        title="No portfolio data yet"
        description="Run the ingestion pipeline against a live source, or seed the simulated dataset with `npm run seed:demo`, to populate the radar."
      />
    );
  }

  const periodEnd = latest.periodEnd;
  const [pulse, accumulation, distribution, early, disagreements, sectors] = await Promise.all([
    getMarketPulse(periodEnd),
    getTopAccumulation(periodEnd, 6),
    getTopDistribution(periodEnd, 6),
    getEarlySignals(periodEnd, 6),
    getDisagreements(periodEnd, 6),
    getSectorRotation(periodEnd, 12),
  ]);

  return (
    <div className="space-y-8">
      {/* ------------------------------------------------------------ hero */}
      <section className="fade-up flex flex-col gap-4 border-b border-line pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">MF Alpha Radar · {fmtMonth(periodEnd)} portfolios</div>
          <h1 className="mt-2 text-[38px] font-semibold leading-[1.05] tracking-[-0.03em] text-ink lg:text-[46px]">
            Follow the money
          </h1>
          <p className="mt-2.5 max-w-xl text-[13px] leading-relaxed text-ink-3">
            Track where India&apos;s best fund managers are putting capital — what they bought, what they sold, and where
            conviction is building before it becomes consensus.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 lg:items-end">
          <DataFreshnessBadge periodEnd={periodEnd} updatedAt={latest.updatedAt} />
          <div className="flex gap-2">
            <Link
              href="/brief"
              className="flex items-center gap-1.5 rounded border border-line px-3 py-1.5 text-[11px] text-ink-2 transition-colors hover:border-line-strong hover:bg-panel-2"
            >
              MF Alpha Letter
              <ArrowUpRight className="h-3 w-3" />
            </Link>
            <button
              data-command-trigger
              className="flex items-center gap-1.5 rounded border border-accum/30 bg-accum/10 px-3 py-1.5 text-[11px] font-medium text-accum transition-colors hover:bg-accum/15"
            >
              Search the radar
              <kbd className="rounded border border-accum/25 px-1 font-mono text-[10px]">⌘K</kbd>
            </button>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------- market pulse */}
      <section className="fade-up">
        <SectionTitle hint="Aggregated across every fund that disclosed this month">Market pulse</SectionTitle>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
          <MetricCard label="Funds reporting" value={fmtIndian(pulse.fundsReporting)} hint={`${pulse.houses} fund houses`} />
          <MetricCard label="Stocks tracked" value={fmtIndian(pulse.stocksTracked)} hint="With ownership this month" />
          <MetricCard
            label="Gross buying"
            value={fmtCr(pulse.grossBuyCr)}
            tone="accum"
            hint="Estimated from weight changes × AUM"
          />
          <MetricCard label="Gross selling" value={fmtCr(pulse.grossSellCr)} tone="dist" hint="Reductions and exits" />
          <MetricCard
            label="Net flow"
            value={fmtCr(pulse.netFlowCr)}
            tone={pulse.netFlowCr >= 0 ? "accum" : "dist"}
            hint="Buying less selling"
          />
          <MetricCard
            label="New conviction"
            value={fmtIndian(pulse.newConvictionNames)}
            tone="intel"
            hint={`${pulse.initiations} initiations vs ${pulse.exits} exits`}
          />
        </div>
      </section>

      {/* ------------------------------------------- this month's biggest moves */}
      <section className="fade-up space-y-6">
        <SectionTitle
          hint="Ranked by model-derived scores — click any name for the full evidence"
          action={
            <Link href="/stocks" className="text-[11px] text-ink-3 transition-colors hover:text-ink">
              All stocks →
            </Link>
          }
        >
          This month&apos;s biggest moves
        </SectionTitle>

        <div>
          <div className="mb-2.5 flex items-center gap-2">
            <Flame className="h-3.5 w-3.5 text-accum" />
            <span className="text-[12px] font-semibold text-ink">Strong accumulation</span>
            <span className="text-[11px] text-ink-4">Highest MF Accumulation Score</span>
          </div>
          <CardGrid>
            {accumulation.map((c, i) => (
              <SignalCard
                key={c.stockId}
                card={c}
                tone="accum"
                rank={i + 1}
                metrics={[
                  { label: "Funds buying", value: `${c.buyers} of ${c.owners} owners` },
                  { label: "Weight change", value: <Delta bps={c.weightChangeBps} /> },
                  { label: "New initiations", value: c.initiations },
                  { label: "Smart money", value: c.smartMoney === null ? "—" : `${Math.round(c.smartMoney)}/100` },
                ]}
              />
            ))}
          </CardGrid>
        </div>

        <div>
          <div className="mb-2.5 flex items-center gap-2">
            <TriangleAlert className="h-3.5 w-3.5 text-dist" />
            <span className="text-[12px] font-semibold text-ink">Distribution</span>
            <span className="text-[11px] text-ink-4">Largest aggregate weight reductions</span>
          </div>
          <CardGrid>
            {distribution.map((c, i) => (
              <SignalCard
                key={c.stockId}
                card={c}
                tone="dist"
                rank={i + 1}
                metrics={[
                  { label: "Funds reducing", value: `${c.sellers - c.exits} + ${c.exits} exited` },
                  { label: "Weight change", value: <Delta bps={c.weightChangeBps} /> },
                  { label: "Full exits", value: c.exits },
                  { label: "Still owned by", value: `${c.owners} funds` },
                ]}
              />
            ))}
          </CardGrid>
        </div>

        <div>
          <div className="mb-2.5 flex items-center gap-2">
            <Eye className="h-3.5 w-3.5 text-violet" />
            <span className="text-[12px] font-semibold text-ink">Early signals</span>
            <span className="text-[11px] text-ink-4">Accumulation before the crowd arrives</span>
          </div>
          <CardGrid>
            {early.map((c, i) => (
              <SignalCard
                key={c.stockId}
                card={c}
                tone="violet"
                rank={i + 1}
                metrics={[
                  { label: "Owners", value: `${c.owners} funds` },
                  { label: "Breadth", value: c.ownershipBreadth === null ? "—" : `${c.ownershipBreadth.toFixed(0)}% of universe` },
                  { label: "New entrants", value: c.initiations },
                  { label: "Streak", value: `${c.consecutiveMonths}M` },
                ]}
              />
            ))}
          </CardGrid>
        </div>

        <div>
          <div className="mb-2.5 flex items-center gap-2">
            <Swords className="h-3.5 w-3.5 text-watch" />
            <span className="text-[12px] font-semibold text-ink">Disagreement</span>
            <span className="text-[11px] text-ink-4">Sophisticated funds on opposite sides</span>
          </div>
          <CardGrid>
            {disagreements.map((c, i) => (
              <SignalCard
                key={c.stockId}
                card={c}
                tone="watch"
                rank={i + 1}
                metrics={[
                  { label: "Bullish funds", value: c.buyers },
                  { label: "Bearish funds", value: c.sellers },
                  { label: "Net weight", value: <Delta bps={c.weightChangeBps} /> },
                  { label: "Owners", value: c.owners },
                ]}
              />
            ))}
          </CardGrid>
        </div>
      </section>

      {/* --------------------------------------------------- sector rotation */}
      <section className="fade-up">
        <SectionTitle
          hint="Momentum score blends 1M change, 3M/6M trend and breadth of participation"
          action={
            <Link href="/sectors" className="text-[11px] text-ink-3 transition-colors hover:text-ink">
              Full rotation map →
            </Link>
          }
        >
          Sector rotation
        </SectionTitle>
        <Panel>
          <PanelHeader
            title="Sector momentum map"
            subtitle="Click a sector to see the stocks driving the signal"
            action={<span className="text-[10px] uppercase tracking-wider text-ink-4">Score · Δ weight · funds</span>}
          />
          <SectorMomentumMap
            rows={sectors.map((s) => ({
              sectorId: s.sectorId,
              name: s.sector.name,
              momentumScore: s.momentumScore,
              weightChangeBps: s.weightChangeBps,
              fundsBuying: s.fundsBuying,
              fundsSelling: s.fundsSelling,
            }))}
          />
        </Panel>
      </section>

      <footer className="border-t border-line pt-5 text-[11px] leading-relaxed text-ink-4">
        MF Alpha Radar surfaces patterns in disclosed institutional portfolios. Scores are model-derived and shown with
        their full methodology; they are research signals, not investment advice, and no output here is a recommendation
        to buy or sell any security.
      </footer>
    </div>
  );
}
