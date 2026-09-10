import { Suspense } from "react";
import { SectionTitle } from "@/components/ui/Panel";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { StockScreenTable } from "@/components/stocks/StockScreenTable";
import { getLatestPeriod } from "@/lib/queries/common";
import { getStockScreen } from "@/lib/queries/stocks";

export const dynamic = "force-dynamic";

const VIEW_COPY: Record<string, { title: string; hint: string }> = {
  accumulation: { title: "Top accumulation", hint: "Ranked by MF Accumulation Score" },
  distribution: { title: "Distribution", hint: "Where funds are reducing and exiting" },
  early: { title: "Early accumulation", hint: "Institutional buying before consensus — high conviction, low ownership breadth" },
  initiations: { title: "New initiations", hint: "Stocks where funds opened brand-new positions" },
  persistent: { title: "Persistent accumulation", hint: "Consecutive months of net accumulation" },
  crowded: { title: "Crowded positions", hint: "Very widely held — late-stage positioning" },
  all: { title: "Stock universe", hint: "Every stock owned by at least one tracked fund" },
};

export default async function StocksPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; min?: string; months?: string }>;
}) {
  const sp = await searchParams;
  const view = sp.view ?? "all";
  const latest = await getLatestPeriod();
  if (!latest) return <EmptyState title="No data" description="Seed the simulated dataset or run the ingestion pipeline." />;

  const rows = await getStockScreen(latest.periodEnd);
  const copy = VIEW_COPY[view] ?? VIEW_COPY.all;

  const filtered = (() => {
    switch (view) {
      case "accumulation":
        return rows.filter((r) => r.netBuyers > 0).sort((a, b) => (b.accumulationScore ?? 0) - (a.accumulationScore ?? 0));
      case "distribution":
        return rows.filter((r) => r.netBuyers < 0).sort((a, b) => a.weightChangeBps - b.weightChangeBps);
      case "early":
        return rows
          .filter((r) => (r.earlySignalScore ?? 0) > 40 && (r.ownershipBreadth ?? 100) < 40)
          .sort((a, b) => (b.earlySignalScore ?? 0) - (a.earlySignalScore ?? 0));
      case "initiations": {
        const min = Number(sp.min ?? 3);
        return rows.filter((r) => r.initiations >= min).sort((a, b) => b.initiations - a.initiations);
      }
      case "persistent": {
        const months = Number(sp.months ?? 3);
        return rows.filter((r) => r.streak >= months).sort((a, b) => b.streak - a.streak || (b.accumulationScore ?? 0) - (a.accumulationScore ?? 0));
      }
      case "crowded":
        return rows.filter((r) => (r.crowdingScore ?? 0) >= 60).sort((a, b) => (b.crowdingScore ?? 0) - (a.crowdingScore ?? 0));
      default:
        return rows.sort((a, b) => (b.accumulationScore ?? 0) - (a.accumulationScore ?? 0));
    }
  })();

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">Stocks</div>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.025em] text-ink">{copy.title}</h1>
          <p className="mt-2 max-w-2xl text-[12px] text-ink-3">{copy.hint}</p>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>

      <SectionTitle hint={`${filtered.length} of ${rows.length} tracked names`}>Screen</SectionTitle>
      <Suspense fallback={<SkeletonRows rows={10} />}>
        <StockScreenTable rows={filtered} activeView={view} />
      </Suspense>
    </div>
  );
}
