"use client";

import { useEffect, useState } from "react";

export default function Home() {
  const [flows, setFlows] = useState({
    fii: 0,
    dii: 0,
    blockDeals: 0,
  });

  useEffect(() => {
    fetch("/api/flows")
      .then((res) => res.json())
      .then((data) => setFlows(data));
  }, []);

  return (
    <div className="min-h-screen bg-[#0b1020] text-white">
      <nav className="mx-auto flex max-w-7xl items-center justify-between border-b border-white/10 px-8 py-5">
        <div className="text-2xl font-semibold tracking-tight">CapitalRadar</div>
        <div className="flex gap-8 text-sm text-zinc-300">
          <span>Dashboard</span>
          <span>Flows</span>
          <span>Smart Money</span>
          <span>IPO</span>
          <span>Funds</span>
        </div>
      </nav>

      <section className="mx-auto flex max-w-7xl flex-col items-center px-8 py-16 text-center">
        <p className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-4 py-1 text-sm text-cyan-300">
          Institutional Market Intelligence
        </p>

        <h1 className="mt-6 max-w-4xl text-6xl font-semibold tracking-tight">
          Track capital flows, investor activity, and market signals.
        </h1>

        <p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-400">
          CapitalRadar brings together institutional flows, smart money activity,
          IPO intelligence, and fund profiles into one elegant market dashboard.
        </p>
      </section>

      <section className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-8 md:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
          <p className="text-sm text-zinc-400">FII Net Flow</p>
          <h2 className="mt-3 text-4xl font-semibold text-green-400">
            +₹{flows.fii} Cr
          </h2>
          <p className="mt-3 text-sm text-zinc-500">
            Daily net institutional buying activity
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
          <p className="text-sm text-zinc-400">DII Net Flow</p>
          <h2 className="mt-3 text-4xl font-semibold text-red-400">
            ₹{flows.dii} Cr
          </h2>
          <p className="mt-3 text-sm text-zinc-500">
            Domestic institution net selling trend
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
          <p className="text-sm text-zinc-400">Block Deals Today</p>
          <h2 className="mt-3 text-4xl font-semibold text-white">
            {flows.blockDeals}
          </h2>
          <p className="mt-3 text-sm text-zinc-500">
            Large negotiated transactions detected
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-8 py-20">
        <div className="mb-10 text-center">
          <h3 className="text-3xl font-semibold tracking-tight">CapitalRadar Modules</h3>
          <p className="mt-3 text-zinc-400">
            Designed for institutional investors, IR teams, and serious market participants.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-7">
            <h4 className="text-xl font-semibold">Market Flows</h4>
            <p className="mt-3 leading-7 text-zinc-400">
              Track FII and DII flows, block deals, bulk deals, and major daily liquidity shifts.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-7">
            <h4 className="text-xl font-semibold">Smart Money</h4>
            <p className="mt-3 leading-7 text-zinc-400">
              Monitor insider trades, promoter buying or selling, and mutual fund activity across stocks.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-7">
            <h4 className="text-xl font-semibold">IPO Intelligence</h4>
            <p className="mt-3 leading-7 text-zinc-400">
              Follow IPO pipelines, anchor allocation trends, valuations, peer comps, and sector setup.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-7">
            <h4 className="text-xl font-semibold">Fund Intelligence</h4>
            <p className="mt-3 leading-7 text-zinc-400">
              Build profiles of funds, CIOs, PMs, analysts, and institutional investors with searchable notes.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}