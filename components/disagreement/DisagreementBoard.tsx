"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/util/cn";
import { Panel } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/SignalBadge";
import { Delta } from "@/components/ui/Delta";
import { fmtCr } from "@/lib/util/num";
import type { DisagreementRow } from "@/lib/queries/sectors";

/**
 * The disagreement board. Each row splits the month's activity into two camps
 * and quantifies how they differ on the dimensions we can actually observe:
 * conviction size, fund quality, mandate (category) and estimated rupee flow.
 */
export function DisagreementBoard({ rows }: { rows: DisagreementRow[] }) {
  const [open, setOpen] = useState<string | null>(rows[0]?.id ?? null);

  if (!rows.length) {
    return (
      <Panel>
        <div className="px-4 py-10 text-center text-[12px] text-ink-4">
          No two-sided positioning met the threshold this month.
        </div>
      </Panel>
    );
  }

  return (
    <div className="space-y-2">
      {rows.map((r) => {
        const total = r.bullCount + r.bearCount || 1;
        const bullPct = (r.bullCount / total) * 100;
        const isOpen = open === r.id;

        return (
          <Panel key={r.id} className={cn("overflow-hidden transition-colors", isOpen && "border-line-strong")}>
            <button
              onClick={() => setOpen(isOpen ? null : r.id)}
              className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-panel-2/50"
            >
              <div className="w-[150px] shrink-0">
                <div className="text-[13px] font-semibold text-ink">{r.symbol}</div>
                <div className="truncate text-[10px] text-ink-4">{r.sector ?? "—"}</div>
              </div>

              {/* the split bar — the visual core of the page */}
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider">
                  <span className="text-accum">{r.bullCount} bullish</span>
                  <span className="text-ink-4">{r.owners} own it</span>
                  <span className="text-dist">{r.bearCount} bearish</span>
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-panel-2">
                  <div className="bg-accum/80 transition-[width] duration-500" style={{ width: `${bullPct}%` }} />
                  <div className="bg-dist/80 transition-[width] duration-500" style={{ width: `${100 - bullPct}%` }} />
                </div>
              </div>

              <div className="hidden w-[92px] shrink-0 text-right md:block">
                <div className="text-[10px] uppercase tracking-wider text-ink-4">Net weight</div>
                <Delta bps={r.netWeightBps} />
              </div>
              <div className="w-[74px] shrink-0 text-right">
                <div className="text-[10px] uppercase tracking-wider text-ink-4">Score</div>
                <div className="tnum text-[15px] font-semibold text-watch">{Math.round(r.disagreementScore)}</div>
              </div>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-ink-4 transition-transform", isOpen && "rotate-180")} />
            </button>

            {isOpen && (
              <div className="fade-up border-t border-line">
                <div className="grid gap-px bg-line md:grid-cols-2">
                  <Camp
                    title="The bull case is being expressed by"
                    tone="accum"
                    funds={r.topBulls}
                    quality={r.bullQuality}
                    flowCr={r.bullFlowCr}
                    categories={r.bullCategories}
                    count={r.bullCount}
                    extra={`${r.newBuyers} opened brand-new positions`}
                  />
                  <Camp
                    title="The bear case is being expressed by"
                    tone="dist"
                    funds={r.topBears}
                    quality={r.bearQuality}
                    flowCr={r.bearFlowCr}
                    categories={r.bearCategories}
                    count={r.bearCount}
                    extra={`${r.exits} exited the position entirely`}
                  />
                </div>

                <div className="border-t border-line px-4 py-3">
                  <div className="eyebrow mb-2">Where the two camps actually differ</div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <Dimension
                      label="Fund quality"
                      value={
                        r.bullQuality !== null && r.bearQuality !== null
                          ? `${Math.round(r.bullQuality)} vs ${Math.round(r.bearQuality)}`
                          : "—"
                      }
                      note={
                        r.bullQuality !== null && r.bearQuality !== null
                          ? r.bullQuality > r.bearQuality
                            ? "Higher-scoring funds are on the buy side"
                            : "Higher-scoring funds are on the sell side"
                          : "Quality scores unavailable for one camp"
                      }
                    />
                    <Dimension
                      label="Conviction size"
                      value={`${fmtCr(r.bullFlowCr)} vs ${fmtCr(r.bearFlowCr)}`}
                      note="Estimated rupee flow, weight change × AUM"
                    />
                    <Dimension
                      label="Mandate mix"
                      value={`${r.bullCategories.length} vs ${r.bearCategories.length} categories`}
                      note={`Buyers: ${r.bullCategories.slice(0, 3).map(pretty).join(", ") || "—"}`}
                    />
                    <Dimension
                      label="Position turnover"
                      value={`${r.newBuyers} new / ${r.exits} exits`}
                      note="Fresh entries against complete exits"
                    />
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <Link
                      href={`/stocks/${r.slug}`}
                      className="rounded border border-line px-2.5 py-1 text-[11px] text-ink-2 transition-colors hover:border-line-strong hover:bg-panel-2"
                    >
                      Full intelligence on {r.symbol} →
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </Panel>
        );
      })}
    </div>
  );
}

function Camp({
  title, tone, funds, quality, flowCr, categories, count, extra,
}: {
  title: string;
  tone: "accum" | "dist";
  funds: Array<{ id: string; name: string; house: string; bps: number; quality: number | null; status: string }>;
  quality: number | null;
  flowCr: number;
  categories: string[];
  count: number;
  extra: string;
}) {
  return (
    <div className="bg-panel px-4 py-3">
      <div className="flex items-baseline justify-between">
        <span className={cn("text-[11px] font-semibold uppercase tracking-wider", tone === "accum" ? "text-accum" : "text-dist")}>
          {title}
        </span>
        <span className="tnum text-[12px] text-ink-3">{count} funds</span>
      </div>
      <div className="mt-1 text-[11px] text-ink-4">
        Avg quality {quality === null ? "—" : Math.round(quality)}/100 · {fmtCr(flowCr)} estimated flow · {extra}
      </div>
      <div className="mt-2.5 space-y-1">
        {funds.map((f) => (
          <div key={f.id} className="flex items-center gap-2">
            <Link href={`/funds/${f.id}`} className="min-w-0 flex-1 truncate text-[12px] text-ink-2 transition-colors hover:text-ink">
              {f.name}
            </Link>
            {f.status === "INITIATED" && <Badge tone="violet">New</Badge>}
            {f.status === "EXITED" && <Badge tone="dist">Exit</Badge>}
            <span className="tnum w-11 shrink-0 text-right text-[11px] text-ink-4">
              {f.quality === null ? "—" : Math.round(f.quality)}
            </span>
            <span className="w-[68px] shrink-0 text-right"><Delta bps={f.bps} className="text-[11px]" /></span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {categories.slice(0, 5).map((c) => (
          <span key={c} className="rounded border border-line px-1.5 py-px text-[9px] uppercase tracking-wider text-ink-4">
            {pretty(c)}
          </span>
        ))}
      </div>
    </div>
  );
}

function Dimension({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded border border-line bg-surface px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-ink-4">{label}</div>
      <div className="tnum mt-0.5 text-[13px] text-ink">{value}</div>
      <div className="mt-0.5 text-[10px] leading-snug text-ink-4">{note}</div>
    </div>
  );
}

function pretty(c: string) {
  return c.replace(/_/g, " ").toLowerCase();
}
