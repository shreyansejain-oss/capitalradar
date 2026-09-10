"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Radar, Search } from "lucide-react";
import { cn } from "@/lib/util/cn";
import { fmtDate } from "@/lib/util/date";

const NAV = [
  { href: "/", label: "Radar" },
  { href: "/stocks", label: "Stocks" },
  { href: "/funds", label: "Funds" },
  { href: "/managers", label: "Managers" },
  { href: "/sectors", label: "Sectors" },
  { href: "/disagreement", label: "Disagreement" },
  { href: "/backtest", label: "Backtest" },
  { href: "/my-bets", label: "My Bets" },
];

export function TopNav({ latestPeriod, updatedAt }: { latestPeriod: Date | string | null; updatedAt: Date | string | null }) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-base/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1600px] items-center gap-6 px-5 lg:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2 py-3">
          <Radar className="h-4 w-4 text-accum" />
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink">
            MF ALPHA <span className="text-accum">RADAR</span>
          </span>
        </Link>

        <nav className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative whitespace-nowrap px-2.5 py-3 text-[12px] font-medium transition-colors",
                  active ? "text-ink" : "text-ink-3 hover:text-ink-2",
                )}
              >
                {item.label}
                {active && <span className="absolute inset-x-2.5 bottom-0 h-[2px] rounded-t bg-accum" />}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-3">
          <button
            data-command-trigger
            className="hidden items-center gap-2 rounded border border-line px-2.5 py-1.5 text-[11px] text-ink-4 transition-colors hover:border-line-strong hover:text-ink-3 md:flex"
          >
            <Search className="h-3 w-3" />
            <span>Search</span>
            <kbd className="rounded border border-line bg-panel-2 px-1 py-px font-mono text-[10px] text-ink-4">⌘K</kbd>
          </button>
          <div className="hidden text-right lg:block">
            <div className="text-[9px] uppercase tracking-[0.14em] text-ink-4">Data updated</div>
            <div className="tnum text-[11px] text-ink-2">{fmtDate(updatedAt ?? latestPeriod)}</div>
          </div>
          <Link
            href="/data-health"
            title="Data health"
            className="flex items-center gap-1.5 rounded border border-line px-2 py-1.5 transition-colors hover:border-line-strong"
          >
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accum" />
            <span className="text-[10px] uppercase tracking-wider text-ink-4">Live</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
