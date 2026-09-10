"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Delta } from "@/components/ui/Delta";
import { StageBadge } from "@/components/ui/SignalBadge";
import { SparkLine } from "@/components/charts/Charts";
import { cn } from "@/lib/util/cn";
import type { ScreenRow } from "@/lib/queries/stocks";

const VIEWS = [
  { key: "all", label: "All" },
  { key: "accumulation", label: "Accumulation" },
  { key: "early", label: "Early" },
  { key: "persistent", label: "Persistent" },
  { key: "initiations", label: "New buys" },
  { key: "distribution", label: "Distribution" },
  { key: "crowded", label: "Crowded" },
];

export function StockScreenTable({ rows, activeView }: { rows: ScreenRow[]; activeView: string }) {
  const router = useRouter();

  const columns: Column<ScreenRow>[] = [
    {
      key: "symbol",
      header: "Stock",
      value: (r) => r.symbol,
      width: "180px",
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate text-[12px] font-medium text-ink-2">{r.symbol}</div>
          <div className="truncate text-[10px] text-ink-4">{r.sector ?? "—"}</div>
        </div>
      ),
    },
    {
      key: "accumulationScore",
      header: "MF Score",
      value: (r) => r.accumulationScore,
      align: "right",
      width: "84px",
      tooltip: "MF Accumulation Score, 0-100. Click a stock for the full methodology.",
      render: (r) => <span className="tnum font-medium text-ink">{Math.round(r.accumulationScore ?? 0)}</span>,
    },
    { key: "owners", header: "Owners", value: (r) => r.owners, align: "right", width: "70px" },
    {
      key: "buyers",
      header: "Buyers",
      value: (r) => r.buyers,
      align: "right",
      width: "70px",
      render: (r) => <span className="tnum text-accum">{r.buyers}</span>,
    },
    {
      key: "sellers",
      header: "Sellers",
      value: (r) => r.sellers,
      align: "right",
      width: "70px",
      render: (r) => <span className="tnum text-dist">{r.sellers}</span>,
    },
    {
      key: "initiations",
      header: "New",
      value: (r) => r.initiations,
      align: "right",
      width: "62px",
      render: (r) => <span className={cn("tnum", r.initiations > 0 ? "text-violet" : "text-ink-4")}>{r.initiations}</span>,
    },
    {
      key: "exits",
      header: "Exited",
      value: (r) => r.exits,
      align: "right",
      width: "68px",
      render: (r) => <span className={cn("tnum", r.exits > 0 ? "text-dist" : "text-ink-4")}>{r.exits}</span>,
    },
    {
      key: "weightChangeBps",
      header: "Δ Weight",
      value: (r) => r.weightChangeBps,
      align: "right",
      width: "92px",
      tooltip: "Change in average portfolio weight across the tracked universe, in basis points",
      render: (r) => <Delta bps={r.weightChangeBps} />,
    },
    {
      key: "trend3m",
      header: "3M",
      value: (r) => r.trend3m,
      align: "right",
      width: "88px",
      render: (r) => <Delta bps={r.trend3m} className="text-[11px]" />,
    },
    {
      key: "trend6m",
      header: "6M",
      value: (r) => r.trend6m,
      align: "right",
      width: "88px",
      optional: true,
      render: (r) => <Delta bps={r.trend6m} className="text-[11px]" />,
    },
    {
      key: "spark",
      header: "Trend",
      value: (r) => r.accumulationScore,
      align: "center",
      width: "80px",
      sortable: false,
      render: (r) => (
        <div className="w-[68px]">
          <SparkLine data={r.spark} tone={r.weightChangeBps >= 0 ? "accum" : "dist"} height={26} />
        </div>
      ),
    },
    {
      key: "breadth",
      header: "Breadth",
      value: (r) => r.ownershipBreadth,
      align: "right",
      width: "80px",
      optional: true,
      render: (r) => <span className="tnum text-ink-3">{r.ownershipBreadth?.toFixed(0)}%</span>,
    },
    {
      key: "smartMoneyScore",
      header: "Smart $",
      value: (r) => r.smartMoneyScore,
      align: "right",
      width: "78px",
      optional: true,
      render: (r) => <span className="tnum text-ink-2">{Math.round(r.smartMoneyScore ?? 0)}</span>,
    },
    {
      key: "streak",
      header: "Streak",
      value: (r) => r.streak,
      align: "right",
      width: "70px",
      optional: true,
      render: (r) => <span className="tnum text-ink-3">{r.streak ? `${r.streak}M` : "—"}</span>,
    },
    {
      key: "stage",
      header: "Signal",
      value: (r) => r.stage,
      align: "left",
      width: "150px",
      render: (r) => <StageBadge stage={r.stage} />,
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      hrefFor={(r) => `/stocks/${r.slug}`}
      initialSort={{ key: "accumulationScore", dir: "desc" }}
      pageSize={30}
      searchPlaceholder="Filter by symbol, name or sector…"
      exportName="mf-alpha-radar-stocks"
      emptyTitle="No stocks match this screen"
      emptyDescription="Try a different view or widen the filter."
      toolbar={
        <div className="flex flex-wrap items-center gap-1">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              onClick={() => router.push(v.key === "all" ? "/stocks" : `/stocks?view=${v.key}`)}
              className={cn(
                "h-7 rounded border px-2 text-[11px] transition-colors",
                activeView === v.key
                  ? "border-accum/30 bg-accum/10 text-accum"
                  : "border-line text-ink-3 hover:border-line-strong hover:text-ink-2",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      }
    />
  );
}
