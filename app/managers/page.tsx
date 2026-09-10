import { EmptyState } from "@/components/ui/States";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { ManagerTable } from "@/components/managers/ManagerTable";
import { getLatestPeriod } from "@/lib/queries/common";
import { getManagerTable } from "@/lib/queries/funds";

export const dynamic = "force-dynamic";

export default async function ManagersPage() {
  const latest = await getLatestPeriod();
  if (!latest) return <EmptyState title="No data" />;
  const rows = await getManagerTable(latest.periodEnd);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">Managers</div>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.025em] text-ink">Who is actually deciding</h1>
          <p className="mt-2 max-w-3xl text-[12px] leading-relaxed text-ink-3">
            Portfolio changes are attributed to whoever managed the scheme at the time, so a manager&apos;s record follows
            them rather than the fund. Style dimensions are inferred from disclosed holdings and labelled as calculated.
          </p>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>
      <ManagerTable rows={rows} />
    </div>
  );
}
