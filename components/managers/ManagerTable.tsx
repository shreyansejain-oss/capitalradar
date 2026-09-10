"use client";

import { DataTable, type Column } from "@/components/ui/DataTable";
import { ScoreBar } from "@/components/ui/Delta";
import { fmtCr } from "@/lib/util/num";
import type { ManagerRow } from "@/lib/queries/funds";

export function ManagerTable({ rows }: { rows: ManagerRow[] }) {
  const columns: Column<ManagerRow>[] = [
    {
      key: "name",
      header: "Manager",
      value: (r) => r.name,
      width: "190px",
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate text-[12px] font-medium text-ink-2">{r.name}</div>
          <div className="truncate text-[10px] text-ink-4">{r.house}</div>
        </div>
      ),
    },
    {
      key: "avgFundQuality",
      header: "Avg fund quality",
      value: (r) => r.avgFundQuality,
      align: "right",
      width: "126px",
      render: (r) => (
        <div className="flex items-center justify-end gap-2">
          <ScoreBar value={r.avgFundQuality} className="w-10" height={3} />
          <span className="tnum font-medium text-ink">{r.avgFundQuality === null ? "—" : Math.round(r.avgFundQuality)}</span>
        </div>
      ),
    },
    { key: "aumCr", header: "AUM managed", value: (r) => r.aumCr, align: "right", width: "112px", render: (r) => <span className="tnum text-ink-2">{fmtCr(r.aumCr)}</span> },
    { key: "fundsManaged", header: "Funds", value: (r) => r.fundsManaged, align: "right", width: "70px" },
    {
      key: "tenureMonths",
      header: "Tenure",
      value: (r) => r.tenureMonths,
      align: "right",
      width: "84px",
      render: (r) => <span className="tnum text-ink-2">{r.tenureMonths === null ? "—" : `${(r.tenureMonths / 12).toFixed(1)}y`}</span>,
    },
    { key: "concentration", header: "Concentration", value: (r) => r.concentration, align: "right", width: "112px", render: (r) => <ScoreCell v={r.concentration} /> },
    { key: "turnover", header: "Turnover", value: (r) => r.turnover, align: "right", width: "92px", render: (r) => <ScoreCell v={r.turnover} /> },
    { key: "midcapBias", header: "Midcap bias", value: (r) => r.midcapBias, align: "right", width: "104px", optional: true, render: (r) => <ScoreCell v={r.midcapBias} /> },
    { key: "smallcapBias", header: "Smallcap bias", value: (r) => r.smallcapBias, align: "right", width: "112px", optional: true, render: (r) => <ScoreCell v={r.smallcapBias} /> },
    {
      key: "funds",
      header: "Schemes",
      value: (r) => r.funds.map((f) => f.name).join(", "),
      width: "230px",
      sortable: false,
      render: (r) => <span className="truncate text-[11px] text-ink-4">{r.funds.map((f) => f.name).join(" · ")}</span>,
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      hrefFor={(r) => `/managers/${r.slug}`}
      initialSort={{ key: "aumCr", dir: "desc" }}
      pageSize={30}
      searchPlaceholder="Filter by manager, house or scheme…"
      exportName="mf-alpha-radar-managers"
      emptyTitle="No managers"
    />
  );
}

function ScoreCell({ v }: { v: number | null }) {
  if (v === null) return <span className="text-ink-4">—</span>;
  return <span className="tnum text-ink-2">{Math.round(v)}</span>;
}
