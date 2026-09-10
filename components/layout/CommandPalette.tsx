"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Command, Loader2, Search, TrendingUp, User, Zap } from "lucide-react";
import { cn } from "@/lib/util/cn";

/**
 * COMMAND PALETTE (spec §23)
 *
 * Two modes, both structured (no free-form model calls needed):
 *   1. Entity search — type "CDSL" and open its intelligence page.
 *   2. Saved queries — natural-language-shaped shortcuts that map to real,
 *      parameterised database queries, e.g. "stocks where 5+ funds initiated".
 */

type Hit = { type: "stock" | "fund" | "manager" | "sector" | "query"; label: string; sublabel?: string; href: string };

const QUERIES: Hit[] = [
  { type: "query", label: "Show top accumulation this month", href: "/stocks?view=accumulation", sublabel: "Ranked by MF Accumulation Score" },
  { type: "query", label: "Show stocks where 5+ funds initiated positions", href: "/stocks?view=initiations&min=5", sublabel: "New conviction screen" },
  { type: "query", label: "Show stocks being accumulated for 3+ months", href: "/stocks?view=persistent&months=3", sublabel: "Consecutive accumulation streaks" },
  { type: "query", label: "Show what top flexicap funds are buying", href: "/funds?category=FLEXICAP&view=buying", sublabel: "Category buy activity" },
  { type: "query", label: "Show early accumulation before consensus", href: "/stocks?view=early", sublabel: "High conviction, low ownership breadth" },
  { type: "query", label: "Show the biggest fund disagreements", href: "/disagreement", sublabel: "Two-sided institutional positioning" },
  { type: "query", label: "Show sector rotation", href: "/sectors", sublabel: "Where capital is moving at sector level" },
  { type: "query", label: "Show distribution and exits", href: "/stocks?view=distribution", sublabel: "Where funds are selling" },
  { type: "query", label: "Open data health", href: "/data-health", sublabel: "Source freshness and scraper status" },
];

const ICON = {
  stock: TrendingUp,
  fund: Building2,
  manager: User,
  sector: Zap,
  query: Command,
};

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>(QUERIES);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    }
    function onClick(e: MouseEvent) {
      const el = (e.target as HTMLElement).closest("[data-command-trigger]");
      if (el) setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 20);
    else {
      setQuery("");
      setHits(QUERIES);
      setActive(0);
    }
  }, [open]);

  const search = useCallback(async (q: string) => {
    if (!q.trim()) {
      setHits(QUERIES);
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
      const json = (await res.json()) as { hits: Hit[] };
      const matchedQueries = QUERIES.filter((x) => x.label.toLowerCase().includes(q.toLowerCase()));
      setHits([...json.hits, ...matchedQueries]);
      setActive(0);
    } catch {
      /* aborted or offline — keep prior hits */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void search(query), 130);
    return () => clearTimeout(t);
  }, [query, search]);

  function go(hit: Hit) {
    setOpen(false);
    router.push(hit.href);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-sm" onClick={() => setOpen(false)}>
      <div
        className="fade-up w-full max-w-xl overflow-hidden rounded-xl border border-line-strong bg-elevated shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-ink-4" /> : <Search className="h-4 w-4 text-ink-4" />}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, hits.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && hits[active]) {
                go(hits[active]);
              }
            }}
            placeholder="Search a stock, fund or manager — or ask for a screen…"
            className="h-12 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-4 focus:outline-none"
          />
          <kbd className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-4">ESC</kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {hits.length === 0 && <div className="px-3 py-8 text-center text-[12px] text-ink-4">No matches</div>}
          {hits.map((hit, i) => {
            const Icon = ICON[hit.type];
            return (
              <button
                key={`${hit.type}-${hit.href}-${i}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(hit)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
                  i === active ? "bg-panel-2" : "hover:bg-panel-2/60",
                )}
              >
                <Icon className={cn("h-3.5 w-3.5 shrink-0", hit.type === "query" ? "text-violet" : "text-intel")} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-ink">{hit.label}</span>
                  {hit.sublabel && <span className="block truncate text-[11px] text-ink-4">{hit.sublabel}</span>}
                </span>
                <span className="shrink-0 text-[9px] uppercase tracking-wider text-ink-4">{hit.type}</span>
                {i === active && <ArrowRight className="h-3 w-3 shrink-0 text-ink-3" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
