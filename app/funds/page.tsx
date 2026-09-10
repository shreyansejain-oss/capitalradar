import { EmptyState } from "@/components/ui/States";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { FundTable } from "@/components/funds/FundTable";
import { getLatestPeriod } from "@/lib/queries/common";
import { getFundTable } from "@/lib/queries/funds";

export const dynamic = "force-dynamic";

export default async function FundsPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const sp = await searchParams;
  const latest = await getLatestPeriod();
  if (!latest) return <EmptyState title="No data" />;
  let rows = await getFundTable(latest.periodEnd);
  if (sp.category) rows = rows.filter((r) => r.category === sp.category);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">Funds</div>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.025em] text-ink">The tracked universe</h1>
          <p className="mt-2 max-w-3xl text-[12px] leading-relaxed text-ink-3">
            {rows.length} active equity schemes, ranked by Fund Quality Score — a blend of 3Y and 5Y alpha, downside
            protection, consistency, rolling-window success and portfolio construction. Deliberately not a 1-year return
            ranking: a single good year is not skill.
          </p>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>
      <FundTable rows={rows} />
    </div>
  );
}
