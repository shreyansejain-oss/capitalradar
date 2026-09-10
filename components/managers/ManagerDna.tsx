import { cn } from "@/lib/util/cn";
import { Panel, PanelHeader } from "@/components/ui/Panel";

/**
 * MANAGER DNA (spec §6). Explicitly labelled as model-derived: each dimension
 * is inferred from the portfolios the manager actually reported, and the panel
 * states the sample size and confidence rather than presenting a number as fact.
 */
const DIMENSIONS: Array<{ key: string; label: string; hint: string }> = [
  { key: "quality", label: "Quality", hint: "Large-cap, low-cyclicality exposure" },
  { key: "growth", label: "Growth", hint: "Exposure to growth-tilted sectors" },
  { key: "value", label: "Value", hint: "Exposure to value-tilted sectors" },
  { key: "cyclicals", label: "Cyclicals", hint: "Metals, energy, autos, realty, cement" },
  { key: "financials", label: "Financials", hint: "Banks, NBFCs, insurance, capital markets" },
  { key: "midcapBias", label: "Midcap bias", hint: "Weight in ₹25k–1L Cr companies" },
  { key: "smallcapBias", label: "Smallcap bias", hint: "Weight below ₹25k Cr" },
  { key: "concentration", label: "Concentration", hint: "Top-10 weight in the latest portfolio" },
  { key: "turnover", label: "Turnover", hint: "Annualised one-way portfolio churn" },
];

export function ManagerDnaPanel({
  dna,
}: {
  dna: (Record<string, number | null> & { sampleMonths?: number; confidence?: number }) | null;
}) {
  if (!dna) {
    return (
      <Panel>
        <PanelHeader title="Manager DNA" subtitle="Not enough disclosed portfolios to build a fingerprint" />
        <div className="px-4 py-8 text-center text-[12px] text-ink-4">
          A fingerprint needs several months of this manager&apos;s portfolios. None are available yet.
        </div>
      </Panel>
    );
  }

  return (
    <Panel>
      <PanelHeader
        title="Manager DNA"
        subtitle={`Model-derived style fingerprint from ${dna.sampleMonths ?? 0} months of disclosed portfolios`}
        action={
          <span className="rounded border border-watch/25 bg-watch/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-watch">
            Calculated
          </span>
        }
      />
      <div className="space-y-2 p-4">
        {DIMENSIONS.map((d) => {
          const v = dna[d.key];
          const pct = v === null || v === undefined ? 0 : Math.max(0, Math.min(100, v));
          return (
            <div key={d.key} className="group flex items-center gap-3" title={d.hint}>
              <span className="w-[104px] shrink-0 text-[11px] text-ink-3">{d.label}</span>
              <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-panel-2">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-700",
                    pct >= 70 ? "bg-intel" : pct >= 40 ? "bg-intel/70" : "bg-intel/40",
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="tnum w-7 shrink-0 text-right text-[11px] text-ink-2">
                {v === null || v === undefined ? "—" : Math.round(pct)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="border-t border-line px-4 py-2.5 text-[10px] leading-relaxed text-ink-4">
        These are inferences from observed holdings, not statements by the manager. Confidence{" "}
        {Math.round((dna.confidence ?? 0) * 100)}% — it rises with the number of months observed.
      </div>
    </Panel>
  );
}
