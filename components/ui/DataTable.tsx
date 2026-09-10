"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronsUpDown, Download, Search, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/util/cn";
import { EmptyState } from "./States";

/**
 * The workhorse table (spec §29): sorting, filtering, search, column selection,
 * sticky header, row hover, drill-down, pagination and CSV export.
 *
 * Data is passed in already-paginated from the server for large sets; this
 * component paginates client-side only within the page it was handed.
 */

export type Column<T> = {
  key: string;
  header: string;
  /** Extracted value used for sorting, filtering and CSV export. */
  value: (row: T) => string | number | null;
  render?: (row: T) => React.ReactNode;
  align?: "left" | "right" | "center";
  width?: string;
  /** Hidden by default but available in the column picker. */
  optional?: boolean;
  sortable?: boolean;
  tooltip?: string;
};

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  hrefFor,
  initialSort,
  pageSize = 25,
  searchPlaceholder = "Filter…",
  emptyTitle = "No rows",
  emptyDescription,
  exportName = "mf-alpha-radar",
  dense = false,
  toolbar,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  hrefFor?: (row: T) => string;
  initialSort?: { key: string; dir: "asc" | "desc" };
  pageSize?: number;
  searchPlaceholder?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  exportName?: string;
  dense?: boolean;
  toolbar?: React.ReactNode;
}) {
  const [sort, setSort] = useState(initialSort ?? { key: columns[0].key, dir: "desc" as const });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set(columns.filter((c) => c.optional).map((c) => c.key)),
  );

  const visible = columns.filter((c) => !hidden.has(c.key));

  const filtered = useMemo(() => {
    if (!query.trim()) return rows;
    const q = query.toLowerCase();
    return rows.filter((r) => columns.some((c) => String(c.value(r) ?? "").toLowerCase().includes(q)));
  }, [rows, query, columns]);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return filtered;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = col.value(a);
      const bv = col.value(b);
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [filtered, sort, columns]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const paged = sorted.slice(current * pageSize, (current + 1) * pageSize);

  function toggleSort(key: string) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));
    setPage(0);
  }

  function exportCsv() {
    const header = visible.map((c) => `"${c.header.replace(/"/g, '""')}"`).join(",");
    const body = sorted
      .map((r) => visible.map((c) => `"${String(c.value(r) ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportName}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="rounded-lg border border-line bg-panel/50">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder={searchPlaceholder}
            className="h-7 w-full rounded border border-line bg-surface pl-8 pr-2 text-[12px] text-ink placeholder:text-ink-4 focus:border-line-strong focus:outline-none"
          />
        </div>
        {toolbar}
        <div className="relative">
          <button
            onClick={() => setPickerOpen((v) => !v)}
            className="flex h-7 items-center gap-1.5 rounded border border-line px-2 text-[11px] text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2"
          >
            <SlidersHorizontal className="h-3 w-3" />
            Columns
          </button>
          {pickerOpen && (
            <div className="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-line-strong bg-elevated p-1.5 shadow-2xl">
              {columns.map((c) => (
                <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[12px] text-ink-2 hover:bg-panel-2">
                  <input
                    type="checkbox"
                    checked={!hidden.has(c.key)}
                    onChange={() =>
                      setHidden((h) => {
                        const n = new Set(h);
                        if (n.has(c.key)) n.delete(c.key);
                        else n.add(c.key);
                        return n;
                      })
                    }
                    className="accent-intel"
                  />
                  {c.header}
                </label>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={exportCsv}
          className="flex h-7 items-center gap-1.5 rounded border border-line px-2 text-[11px] text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2"
        >
          <Download className="h-3 w-3" />
          CSV
        </button>
      </div>

      {paged.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} className="border-0" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse">
            <thead className="sticky top-0 z-10 bg-panel">
              <tr>
                {visible.map((c) => (
                  <th
                    key={c.key}
                    style={{ width: c.width }}
                    className={cn(
                      "select-none border-b border-line px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-4",
                      c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left",
                    )}
                    title={c.tooltip}
                  >
                    {c.sortable === false ? (
                      c.header
                    ) : (
                      <button
                        onClick={() => toggleSort(c.key)}
                        className={cn(
                          "inline-flex items-center gap-1 transition-colors hover:text-ink-2",
                          sort.key === c.key && "text-ink-2",
                          c.align === "right" && "flex-row-reverse",
                        )}
                      >
                        {c.header}
                        {sort.key === c.key ? (
                          sort.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ChevronsUpDown className="h-3 w-3 opacity-30" />
                        )}
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paged.map((row) => {
                const href = hrefFor?.(row);
                return (
                  <tr key={rowKey(row)} className="group border-b border-line/50 transition-colors last:border-0 hover:bg-panel-2/60">
                    {visible.map((c, i) => {
                      const content = c.render ? c.render(row) : formatCell(c.value(row));
                      return (
                        <td
                          key={c.key}
                          className={cn(
                            dense ? "px-3 py-1.5" : "px-3 py-2.5",
                            "text-[12px] text-ink-2",
                            c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left",
                          )}
                        >
                          {href && i === 0 ? (
                            <Link href={href} className="block transition-colors group-hover:text-ink">
                              {content}
                            </Link>
                          ) : (
                            content
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {sorted.length > pageSize && (
        <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[11px] text-ink-4">
          <span className="tnum">
            {current * pageSize + 1}–{Math.min((current + 1) * pageSize, sorted.length)} of {sorted.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
              className="rounded border border-line px-2 py-1 transition-colors hover:border-line-strong hover:text-ink-2 disabled:opacity-30"
            >
              Prev
            </button>
            <span className="tnum px-2">
              {current + 1} / {pageCount}
            </span>
            <button
              disabled={current >= pageCount - 1}
              onClick={() => setPage(current + 1)}
              className="rounded border border-line px-2 py-1 transition-colors hover:border-line-strong hover:text-ink-2 disabled:opacity-30"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function formatCell(v: string | number | null): React.ReactNode {
  if (v === null || v === undefined) return <span className="text-ink-4">—</span>;
  if (typeof v === "number") return <span className="tnum">{v.toLocaleString("en-IN")}</span>;
  return v;
}
