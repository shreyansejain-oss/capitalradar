/** Formatting helpers. All display numbers go through here so the terminal
 *  renders consistently (Indian numbering where it matters, bps for weights). */

export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

export function fmtBps(v: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const sign = opts.sign === false ? "" : v > 0 ? "+" : "";
  return `${sign}${Math.round(v)} bps`;
}

export function fmtSigned(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}`;
}

/** Indian grouping: 12,34,567 */
export function fmtIndian(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v);
}

export function fmtCr(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (Math.abs(v) >= 100000) return `₹${fmtIndian(v / 100000, 2)} L Cr`;
  return `₹${fmtIndian(v, digits)} Cr`;
}

export function fmtInr(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `₹${fmtIndian(v, digits)}`;
}

export function fmtScore(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${Math.round(v)}`;
}

export function clamp(v: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Map a raw value onto 0-100 via a linear ramp with clamping. */
export function ramp(v: number, lo: number, hi: number): number {
  if (hi === lo) return v >= hi ? 100 : 0;
  return clamp(((v - lo) / (hi - lo)) * 100);
}

/** Diminishing-returns curve: saturating, monotonic, 0 -> 0, k -> ~63. */
export function saturate(v: number, k: number): number {
  if (v <= 0) return 0;
  return clamp(100 * (1 - Math.exp(-v / k)));
}

export function mean(xs: number[]): number {
  if (!xs.length) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function percentileRank(xs: number[], v: number): number {
  if (!xs.length) return 50;
  const below = xs.filter((x) => x < v).length;
  return (below / xs.length) * 100;
}

export function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
