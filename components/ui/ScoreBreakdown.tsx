"use client";

import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { cn } from "@/lib/util/cn";
import { ScoreBar } from "./Delta";

export type BreakdownComponent = {
  key: string;
  label: string;
  value: number;
  weight: number;
  contribution: number;
  detail?: string;
};

export type BreakdownData = {
  total: number;
  components: BreakdownComponent[];
  missing?: string[];
  confidence: number;
};

/**
 * Renders the arithmetic behind a proprietary score. Spec §8: "Make the formula
 * transparent in the UI. Never create arbitrary scores without showing
 * methodology." Every score in the product is clickable down to this view.
 */
export function ScoreBreakdown({
  title,
  data,
  tone = "accum",
  defaultOpen = false,
}: {
  title: string;
  data: BreakdownData;
  tone?: "accum" | "dist" | "watch" | "intel" | "violet";
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg border border-line bg-panel/60">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-panel-2/60"
      >
        <div className="flex items-baseline gap-3">
          <span className="eyebrow">{title}</span>
          <span className="tnum text-[18px] font-semibold leading-none text-ink">{Math.round(data.total)}</span>
          <span className="text-[11px] text-ink-4">/100</span>
        </div>
        <div className="flex items-center gap-2 text-ink-4">
          <span className="text-[10px] uppercase tracking-wider">Methodology</span>
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        </div>
      </button>

      {open && (
        <div className="fade-up border-t border-line px-4 py-3">
          <div className="mb-2.5 flex items-start gap-2 text-[11px] leading-relaxed text-ink-4">
            <Info className="mt-[1px] h-3 w-3 shrink-0" />
            <span>
              Model-derived score. Each component is scaled 0–100, multiplied by its weight, and summed.
              {data.missing?.length ? ` ${data.missing.length} input(s) unavailable — weights renormalised over what exists.` : ""}
            </span>
          </div>

          <table className="w-full">
            <thead>
              <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-4">
                <th className="py-1.5 text-left font-medium">Component</th>
                <th className="py-1.5 text-right font-medium">Score</th>
                <th className="py-1.5 text-right font-medium">Weight</th>
                <th className="py-1.5 text-right font-medium">Contribution</th>
              </tr>
            </thead>
            <tbody>
              {data.components.map((c) => (
                <tr key={c.key} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-3">
                    <div className="text-[12px] text-ink-2">{c.label}</div>
                    {c.detail && <div className="mt-0.5 text-[11px] text-ink-4">{c.detail}</div>}
                    <ScoreBar value={c.value} tone={tone} className="mt-1.5 max-w-[200px]" height={3} />
                  </td>
                  <td className="tnum py-2 text-right align-top text-[12px] text-ink-2">{Math.round(c.value)}</td>
                  <td className="tnum py-2 text-right align-top text-[12px] text-ink-4">{(c.weight * 100).toFixed(0)}%</td>
                  <td className="tnum py-2 text-right align-top text-[12px] font-medium text-ink">
                    {c.contribution.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="pt-2 text-[11px] uppercase tracking-wider text-ink-3" colSpan={3}>
                  Total
                </td>
                <td className="tnum pt-2 text-right text-[13px] font-semibold text-ink">{data.total.toFixed(1)}</td>
              </tr>
            </tfoot>
          </table>

          {data.confidence < 1 && (
            <div className="mt-2 text-[11px] text-watch">
              Confidence {(data.confidence * 100).toFixed(0)}% — computed from a partial input set.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
