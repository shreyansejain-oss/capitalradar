"use client";

import Link from "next/link";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Delta, ScoreBar } from "@/components/ui/Delta";
import { fmtCr, fmtPct } from "@/lib/util/num";
import type { FundRow } from "@/lib/queries/funds";

export function FundTable({ rows }: { rows: FundRow[] }) {
  const columns: Column<FundRow>[] = [
    {
      key: "name",
      header: "Fund",
      value: (r) => r.shortName,
      width: "230px",
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate text-[12px] font-medium text-ink-2">{r.shortName}</div>
          <div className="truncate text-[10px] text-ink-4">
            {r.house} · {r.category.replace(/_/g, " ").toLowerCase()}
          </div>
        </div>
      ),
    },
    {
      key: "quality",
      header: "Quality",
      value: (r) => r.quality,
      align: "right",
      width: "104px",
      tooltip: "Fund Quality Score, 0-100. Model-derived; open the fund for the full breakdown.",
      render: (r) => (
        <div className="flex items-center justify-end gap-2">
          <ScoreBar value={r.quality} className="w-10" height={3} />
          <span className="tnum font-medium text-ink">{r.quality === null ? "—" : Math.round(r.quality)}</span>
        </div>
      ),
    },
    { key: "aumCr", header: "AUM", value: (r) => r.aumCr, align: "right", width: "96px", render: (r) => <span className="tnum text-ink-2">{fmtCr(r.aumCr)}</span> },
    {
      key: "alpha3y",
      header: "3Y alpha",
      value: (r) => r.alpha3y,
      align: "right",
      width: "86px",
      render: (r) => <Delta value={r.alpha3y} suffix="%" />,
    },
    {
      key: "alpha5y",
      header: "5Y alpha",
      value: (r) => r.alpha5y,
      align: "right",
      width: "86px",
      optional: true,
      render: (r) => <Delta value={r.alpha5y} suffix="%" />,
    },
    {
      key: "return1y",
      header: "1Y return",
      value: (r) => r.return1y,
      align: "right",
      width: "88px",
      render: (r) => <span className="tnum text-ink-2">{fmtPct(r.return1y, 1)}</span>,
    },
    {
      key: "downsideCapture",
      header: "Downside",
      value: (r) => r.downsideCapture,
      align: "right",
      width: "88px",
      tooltip: "Downside capture: below 100 means the fund fell less than the market",
      optional: true,
      render: (r) => <span className="tnum text-ink-2">{r.downsideCapture === null ? "—" : `${r.downsideCapture.toFixed(0)}%`}</span>,
    },
    { key: "holdings", header: "Holdings", value: (r) => r.holdings, align: "right", width: "80px" },
    {
      key: "initiated",
      header: "New buys",
      value: (r) => r.initiated,
      align: "right",
      width: "84px",
      render: (r) => <span className="tnum text-violet">{r.initiated}</span>,
    },
    {
      key: "added",
      header: "Added",
      value: (r) => r.added,
      align: "right",
      width: "74px",
      render: (r) => <span className="tnum text-accum">{r.added}</span>,
    },
    {
      key: "reduced",
      header: "Reduced",
      value: (r) => r.reduced,
      align: "right",
      width: "82px",
      render: (r) => <span className="tnum text-dist">{r.reduced}</span>,
    },
    {
      key: "exited",
      header: "Exited",
      value: (r) => r.exited,
      align: "right",
      width: "74px",
      render: (r) => <span className="tnum text-dist">{r.exited}</span>,
    },
    {
      key: "managers",
      header: "Manager",
      value: (r) => r.managers.map((m) => m.name).join(", "),
      width: "150px",
      sortable: false,
      render: (r) => (
        <div className="min-w-0 truncate">
          {r.managers.map((m, i) => (
            <span key={m.slug}>
              {i > 0 && ", "}
              <Link href={`/managers/${m.slug}`} className="text-[11px] text-intel transition-colors hover:text-ink">
                {m.name}
              </Link>
            </span>
          ))}
          {r.managers.length === 0 && <span className="text-ink-4">—</span>}
        </div>
      ),
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      hrefFor={(r) => `/funds/${r.id}`}
      initialSort={{ key: "quality", dir: "desc" }}
      pageSize={30}
      searchPlaceholder="Filter by fund, house or category…"
      exportName="mf-alpha-radar-funds"
      emptyTitle="No funds match"
    />
  );
}
