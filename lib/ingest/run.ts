import { Provenance, ScrapeStatus, SourceKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { monthEnd } from "@/lib/util/date";
import { JobContext } from "./job";
import { getAdapter, registry } from "./adapters";
import type { AdapterRunOptions } from "./adapters/types";

/** Ensure every registered adapter has a DataSource row. Idempotent. */
export async function syncSourceRegistry(): Promise<void> {
  for (const entry of registry) {
    const a = entry.adapter;
    const house = a.houseShortName
      ? await prisma.fundHouse.findUnique({ where: { shortName: a.houseShortName } })
      : null;
    await prisma.dataSource.upsert({
      where: { key: a.key },
      create: {
        key: a.key,
        name: a.name,
        kind: a.kind,
        baseUrl: a.baseUrl,
        robotsUrl: `${a.baseUrl.replace(/\/$/, "")}/robots.txt`,
        rateLimitMs: a.rateLimitMs ?? 2000,
        parserVersion: a.parserVersion,
        enabled: entry.enabledByDefault,
        expectedLagDays: a.expectedLagDays ?? 15,
        notes: entry.notes,
        fundHouseId: house?.id,
      },
      update: {
        name: a.name,
        parserVersion: a.parserVersion,
        rateLimitMs: a.rateLimitMs ?? 2000,
        expectedLagDays: a.expectedLagDays ?? 15,
        fundHouseId: house?.id,
      },
    });
  }
}

export type RunReport = {
  sourceKey: string;
  status: ScrapeStatus | "SKIPPED_DISABLED" | "NO_ADAPTER";
  jobId?: string;
  snapshotsCreated?: number;
  messages?: string[];
  error?: string;
};

export async function runSource(sourceKey: string, options: AdapterRunOptions): Promise<RunReport> {
  const source = await prisma.dataSource.findUnique({ where: { key: sourceKey } });
  if (!source) return { sourceKey, status: "NO_ADAPTER", error: "source not registered" };
  if (!source.enabled) return { sourceKey, status: "SKIPPED_DISABLED" };

  const adapter = getAdapter(sourceKey);
  if (!adapter) return { sourceKey, status: "NO_ADAPTER", error: "no adapter implementation" };

  const ctx = await JobContext.open({
    sourceId: source.id,
    target: `${options.periodEnd.toISOString().slice(0, 10)} ${adapter.kind}`,
    parserVersion: adapter.parserVersion,
    provenance: Provenance.LIVE,
  });

  try {
    const result = await adapter.run(ctx, options);
    const status = await ctx.close(result.messages.join(" | ").slice(0, 2000));
    return { sourceKey, status, jobId: ctx.job.id, snapshotsCreated: result.snapshotsCreated, messages: result.messages };
  } catch (e) {
    await ctx.error("run", (e as Error).message, { detail: (e as Error).stack, fatal: true });
    const status = await ctx.close("adapter threw");
    return { sourceKey, status, jobId: ctx.job.id, error: (e as Error).message };
  }
}

/** Run every enabled source for a month. Used by the monthly cron. */
export async function runAllSources(options: AdapterRunOptions & { kinds?: SourceKind[] }): Promise<RunReport[]> {
  await syncSourceRegistry();
  const sources = await prisma.dataSource.findMany({
    where: { enabled: true, ...(options.kinds ? { kind: { in: options.kinds } } : {}) },
    orderBy: { kind: "asc" },
  });
  const reports: RunReport[] = [];
  for (const s of sources) {
    reports.push(await runSource(s.key, options));
  }
  return reports;
}

export function defaultTargetPeriod(now = new Date()): Date {
  // Portfolios for month M are published in the first half of M+1, so the most
  // recent completable period is the previous month-end.
  return monthEnd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)));
}
