"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtMonthShort } from "@/lib/util/date";

/**
 * Charts that answer questions (spec §30). Each one exists because a specific
 * question is hard to answer from a table:
 *   - is ownership broadening or narrowing?     -> OwnershipChart
 *   - is the aggregate position being built?    -> AccumulationChart
 *   - who is on which side, month by month?     -> BuyersSellersChart
 *   - did price follow the accumulation?        -> PriceVsAccumulationChart
 * Tooltips always show the exact underlying numbers.
 */

const AXIS = { stroke: "transparent", tickLine: false, axisLine: false } as const;

function TerminalTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string; dataKey?: string }>;
  label?: string | number;
  unit?: Record<string, string>;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line-strong bg-elevated/95 px-2.5 py-2 shadow-xl backdrop-blur">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-ink-4">{label}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-2 text-[11px]">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.color }} />
          <span className="text-ink-3">{p.name}</span>
          <span className="tnum ml-auto pl-3 font-medium text-ink">
            {typeof p.value === "number" ? p.value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : p.value}
            {unit?.[String(p.dataKey)] ?? ""}
          </span>
        </div>
      ))}
    </div>
  );
}

export type MonthPoint = {
  period: string;
  owners?: number;
  buyers?: number;
  sellers?: number;
  initiations?: number;
  exits?: number;
  aggregateWeight?: number;
  weightChangeBps?: number;
  accumulationScore?: number;
  price?: number;
};

export function OwnershipChart({ data, height = 190 }: { data: MonthPoint[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
        <defs>
          <linearGradient id="ownersFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5b8cf6" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#5b8cf6" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        <XAxis dataKey="period" {...AXIS} tickFormatter={(v) => fmtMonthShort(v)} minTickGap={22} />
        <YAxis {...AXIS} width={38} allowDecimals={false} />
        <Tooltip content={<TerminalTooltip unit={{ owners: " funds" }} />} />
        <Area type="monotone" dataKey="owners" name="Funds owning" stroke="#5b8cf6" strokeWidth={1.6} fill="url(#ownersFill)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function AccumulationChart({ data, height = 190 }: { data: MonthPoint[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        <XAxis dataKey="period" {...AXIS} tickFormatter={(v) => fmtMonthShort(v)} minTickGap={22} />
        <YAxis {...AXIS} width={38} />
        <Tooltip content={<TerminalTooltip unit={{ weightChangeBps: " bps", aggregateWeight: "%" }} />} />
        <ReferenceLine y={0} stroke="#262c36" />
        <Bar dataKey="weightChangeBps" name="Monthly Δ weight" radius={[2, 2, 0, 0]}>
          {data.map((d, i) => (
            <Cell key={i} fill={(d.weightChangeBps ?? 0) >= 0 ? "#35c46a" : "#f0533f"} fillOpacity={0.75} />
          ))}
        </Bar>
        <Line type="monotone" dataKey="aggregateWeight" name="Avg weight" stroke="#d9a441" strokeWidth={1.6} dot={false} yAxisId={0} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function BuyersSellersChart({ data, height = 190 }: { data: MonthPoint[]; height?: number }) {
  const shaped = data.map((d) => ({ ...d, sellersNeg: -(d.sellers ?? 0) }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={shaped} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} stackOffset="sign">
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        <XAxis dataKey="period" {...AXIS} tickFormatter={(v) => fmtMonthShort(v)} minTickGap={22} />
        <YAxis {...AXIS} width={38} allowDecimals={false} />
        <Tooltip content={<TerminalTooltip unit={{ buyers: " funds", sellersNeg: " funds" }} />} />
        <ReferenceLine y={0} stroke="#262c36" />
        <Bar dataKey="buyers" name="Buying" stackId="a" fill="#35c46a" fillOpacity={0.8} radius={[2, 2, 0, 0]} />
        <Bar dataKey="sellersNeg" name="Selling" stackId="a" fill="#f0533f" fillOpacity={0.8} radius={[0, 0, 2, 2]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PriceVsAccumulationChart({ data, height = 210 }: { data: MonthPoint[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        <XAxis dataKey="period" {...AXIS} tickFormatter={(v) => fmtMonthShort(v)} minTickGap={22} />
        <YAxis yAxisId="p" {...AXIS} width={44} />
        <YAxis yAxisId="s" orientation="right" {...AXIS} width={30} domain={[0, 100]} />
        <Tooltip content={<TerminalTooltip unit={{ price: " ₹", accumulationScore: "/100" }} />} />
        <Area yAxisId="s" type="monotone" dataKey="accumulationScore" name="Accumulation score" stroke="#35c46a" strokeWidth={1.2} fill="#35c46a" fillOpacity={0.09} />
        <Line yAxisId="p" type="monotone" dataKey="price" name="Price" stroke="#e8eaee" strokeWidth={1.6} dot={false} />
        <Legend wrapperStyle={{ fontSize: 10, color: "#757d8a" }} iconSize={8} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function SparkLine({ data, tone = "accum", height = 34 }: { data: Array<{ v: number }>; tone?: "accum" | "dist"; height?: number }) {
  const stroke = tone === "accum" ? "#35c46a" : "#f0533f";
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 2 }}>
        <Line type="monotone" dataKey="v" stroke={stroke} strokeWidth={1.3} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function ConvictionGauge({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, value));
  const angle = (pct / 100) * 180;
  const r = 52;
  const cx = 64;
  const cy = 62;
  const rad = ((180 - angle) * Math.PI) / 180;
  const x = cx + r * Math.cos(rad);
  const y = cy - r * Math.sin(rad);
  const color = pct >= 70 ? "#35c46a" : pct >= 45 ? "#d9a441" : "#f0533f";

  return (
    <div className="flex flex-col items-center">
      <svg width={128} height={74} viewBox="0 0 128 74">
        <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="#1c2129" strokeWidth={8} strokeLinecap="round" />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${x} ${y}`}
          fill="none"
          stroke={color}
          strokeWidth={8}
          strokeLinecap="round"
        />
        <text x={cx} y={cy - 8} textAnchor="middle" className="tnum" fill="#e8eaee" fontSize={20} fontWeight={600}>
          {Math.round(pct)}
        </text>
      </svg>
      <div className="-mt-1 text-[10px] uppercase tracking-wider text-ink-4">{label}</div>
    </div>
  );
}
