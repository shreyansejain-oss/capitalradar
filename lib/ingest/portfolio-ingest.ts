import { AssetType, Provenance, ResolutionMethod } from "@prisma/client";
import { prisma } from "@/lib/db";
import { resolveSecurity } from "@/lib/entity/resolve";
import { cleanIsin } from "@/lib/entity/normalize";
import type { RawHolding } from "@/lib/parsers/table";
import { validateHoldings, type ValidationOptions } from "@/lib/parsers/validate";
import type { JobContext } from "./job";

/**
 * Persist one fund's monthly portfolio.
 *
 * Immutability (spec §37): a (fund, periodEnd) pair may be ingested many times.
 * Each ingestion whose content hash differs from the current version creates
 * version+1 and demotes the previous one. Nothing is ever updated in place, so
 * the historical record stays exactly as it was first published.
 *
 * Idempotency: re-ingesting a byte-identical file is a no-op that returns the
 * existing snapshot.
 */

export type IngestPortfolioInput = {
  fundId: string;
  periodEnd: Date;
  holdings: RawHolding[];
  netAssetsCr?: number | null;
  sourceUrl?: string | null;
  artifactId?: string | null;
  parserVersion: string;
  provenance?: Provenance;
  validation?: ValidationOptions;
  /** Set when market values are reported in a unit other than INR crore. */
  marketValueScaleToCr?: number;
};

export type IngestPortfolioResult = {
  snapshotId: string | null;
  version: number;
  created: boolean;
  validated: boolean;
  holdingsPersisted: number;
  rowsRejected: number;
  unresolved: number;
  criticalIssues: number;
};

export async function ingestPortfolio(
  ctx: JobContext,
  input: IngestPortfolioInput,
): Promise<IngestPortfolioResult> {
  const provenance = input.provenance ?? Provenance.LIVE;
  const scale = input.marketValueScaleToCr ?? 1;

  const validation = validateHoldings(input.holdings, input.validation);
  ctx.counters.rowsParsed += input.holdings.length;
  ctx.counters.rowsRejected += validation.rejected.length;

  // ------------------------------------------------------------- versioning
  const existing = await prisma.monthlyPortfolioSnapshot.findFirst({
    where: { fundId: input.fundId, periodEnd: input.periodEnd },
    orderBy: { version: "desc" },
    include: { holdings: { select: { rawName: true, portfolioWeight: true } } },
  });

  const fingerprint = contentFingerprint(validation.accepted);
  if (existing) {
    const existingFingerprint = contentFingerprint(
      existing.holdings.map((h) => ({ rawName: h.rawName, weight: h.portfolioWeight })),
    );
    if (existingFingerprint === fingerprint) {
      // Same content — idempotent no-op. This is the common re-run path.
      return {
        snapshotId: existing.id,
        version: existing.version,
        created: false,
        validated: existing.validated,
        holdingsPersisted: existing.holdings.length,
        rowsRejected: validation.rejected.length,
        unresolved: 0,
        criticalIssues: 0,
      };
    }
  }

  const nextVersion = (existing?.version ?? 0) + 1;
  if (existing) {
    await ctx.error(
      "versioning",
      `Restatement detected for fund ${input.fundId} @ ${input.periodEnd.toISOString().slice(0, 10)}: storing version ${nextVersion}, prior version preserved`,
    );
  }

  const criticalIssues = validation.issues.filter((i) => i.severity === "CRITICAL").length;
  const validated = validation.ok;

  const snapshot = await prisma.monthlyPortfolioSnapshot.create({
    data: {
      fundId: input.fundId,
      periodEnd: input.periodEnd,
      version: nextVersion,
      isCurrent: true,
      jobId: ctx.job.id,
      artifactId: input.artifactId ?? null,
      sourceUrl: input.sourceUrl ?? null,
      parserVersion: input.parserVersion,
      netAssetsCr: input.netAssetsCr ?? null,
      equityWeightSum: validation.equityWeightSum,
      totalWeightSum: validation.totalWeightSum,
      holdingsCount: validation.accepted.length,
      validated,
      provenance,
    },
  });

  if (existing) {
    await prisma.monthlyPortfolioSnapshot.updateMany({
      where: { fundId: input.fundId, periodEnd: input.periodEnd, id: { not: snapshot.id } },
      data: { isCurrent: false },
    });
  }

  await ctx.issues(validation.issues, snapshot.id);

  // ------------------------------------------------------- entity resolution
  let unresolved = 0;
  const rows: Array<{
    snapshotId: string; fundId: string; stockId: string | null; snapshotDate: Date;
    rawName: string; rawIsin: string | null; assetType: AssetType; shares: number | null;
    marketValueCr: number | null; portfolioWeight: number;
    resolutionMethod: ResolutionMethod; resolutionConfidence: number; provenance: Provenance;
  }> = [];

  for (const h of validation.accepted) {
    const res = await resolveSecurity(
      { rawName: h.rawName, isin: h.rawIsin, sectorName: h.industry },
      { provenance },
    );
    if (!res.stock && res.assetType === AssetType.EQUITY) unresolved++;

    rows.push({
      snapshotId: snapshot.id,
      fundId: input.fundId,
      stockId: res.stock?.id ?? null,
      snapshotDate: input.periodEnd,
      rawName: h.rawName,
      rawIsin: cleanIsin(h.rawIsin),
      assetType: res.assetType,
      shares: h.quantity,
      marketValueCr: h.marketValue !== null ? h.marketValue * scale : null,
      portfolioWeight: h.weight ?? 0,
      resolutionMethod: res.method,
      resolutionConfidence: res.confidence,
      provenance,
    });
  }

  // De-duplicate on the storage unique key before writing.
  const seen = new Set<string>();
  const deduped = rows.filter((r) => {
    const k = `${r.rawName}|${r.rawIsin ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  await prisma.fundHolding.createMany({ data: deduped, skipDuplicates: true });
  ctx.counters.rowsPersisted += deduped.length;

  const equityRows = deduped.filter((r) => r.assetType === AssetType.EQUITY).length;
  if (equityRows > 0 && unresolved > equityRows * 0.15) {
    ctx.requireReview(
      `${unresolved}/${equityRows} equity rows unresolved for fund ${input.fundId} @ ${input.periodEnd.toISOString().slice(0, 10)} — entity resolution needs review`,
    );
  }

  return {
    snapshotId: snapshot.id,
    version: nextVersion,
    created: true,
    validated,
    holdingsPersisted: deduped.length,
    rowsRejected: validation.rejected.length,
    unresolved,
    criticalIssues,
  };
}

/** Stable content hash of a portfolio: what makes a restatement detectable. */
function contentFingerprint(holdings: Array<{ rawName: string; weight: number | null }>): string {
  return holdings
    .map((h) => `${h.rawName.trim().toUpperCase()}:${(h.weight ?? 0).toFixed(4)}`)
    .sort()
    .join("|");
}
