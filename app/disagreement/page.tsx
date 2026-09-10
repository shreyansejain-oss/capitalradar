import { Panel, PanelHeader } from "@/components/ui/Panel";
import { EmptyState } from "@/components/ui/States";
import { DataFreshnessBadge } from "@/components/ui/DataFreshnessBadge";
import { DisagreementBoard } from "@/components/disagreement/DisagreementBoard";
import { getLatestPeriod } from "@/lib/queries/common";
import { getDisagreementTable } from "@/lib/queries/sectors";

export const dynamic = "force-dynamic";

export default async function DisagreementPage() {
  const latest = await getLatestPeriod();
  if (!latest) return <EmptyState title="No data" />;
  const rows = await getDisagreementTable(latest.periodEnd);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="eyebrow">Disagreement</div>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.025em] text-ink">
            Where the smart money disagrees
          </h1>
          <p className="mt-2 max-w-3xl text-[12px] leading-relaxed text-ink-3">
            Stocks where sophisticated funds took opposing positions in the same month. Both camps saw the same
            disclosures and reached opposite conclusions — which usually means the debate is about something specific.
          </p>
        </div>
        <DataFreshnessBadge periodEnd={latest.periodEnd} updatedAt={latest.updatedAt} />
      </header>

      <Panel className="border-intel/20 bg-intel/[0.04]">
        <div className="px-4 py-3 text-[11px] leading-relaxed text-ink-3">
          <span className="font-semibold uppercase tracking-wider text-intel">Facts only.</span> Everything below is
          counted from disclosed portfolios: who bought, who sold, how much, and how the two camps differ by fund
          category, quality and size. The radar does not assert <em>why</em> two managers disagree — attributing a motive
          to a fund from its trade alone would be a fabrication. Where an interpretation is offered elsewhere in the
          product, it is separated and labelled as model interpretation.
        </div>
      </Panel>

      <DisagreementBoard rows={rows} />
    </div>
  );
}
