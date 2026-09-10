import { PositionStatus, Provenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { clamp, ramp, sum } from "@/lib/util/num";
import { monthsBetween } from "@/lib/util/date";

/**
 * MANAGER DNA (spec §6)
 *
 * A style fingerprint computed FROM OBSERVED PORTFOLIOS — never asserted.
 * Every dimension is derived from holdings the manager actually reported, and
 * each fingerprint carries `sampleMonths` and `confidence` so the UI can state
 * plainly how much evidence sits behind it. These are MODEL-DERIVED metrics,
 * labelled as such everywhere they appear.
 *
 * Dimensions:
 *   quality        — exposure to large, established, low-volatility businesses
 *   growth/value   — tilt inferred from the sectors and market-cap bands held
 *   cyclicals      — exposure to cyclical sectors
 *   financials     — exposure to the financials complex
 *   midcap/smallcap bias — market-cap band exposure vs the universe average
 *   concentration  — top-10 weight
 *   turnover       — annualised two-way portfolio churn
 */

const CYCLICAL_SECTORS = ["Metals & Mining", "Oil & Gas", "Cement", "Construction", "Automobile", "Realty", "Chemicals"];
const FINANCIAL_SECTORS = ["Banks", "Financial Services", "Insurance", "Capital Markets", "NBFC"];
const GROWTH_SECTORS = ["Information Technology", "Healthcare", "Capital Markets", "Consumer Services", "Telecom"];
const VALUE_SECTORS = ["Oil & Gas", "Metals & Mining", "Power", "Banks", "Cement"];

export type DnaResult = {
  quality: number | null;
  growth: number | null;
  value: number | null;
  cyclicals: number | null;
  financials: number | null;
  midcapBias: number | null;
  smallcapBias: number | null;
  concentration: number | null;
  turnover: number | null;
  avgHoldingMonths: number | null;
  tenureMonths: number | null;
  fundsManaged: number;
  aumCr: number | null;
  sampleMonths: number;
  confidence: number;
};

export async function computeManagerDna(managerId: string, asOf: Date, provenance: Provenance): Promise<DnaResult | null> {
  const manager = await prisma.fundManager.findUnique({
    where: { id: managerId },
    include: { tenures: { include: { fund: true } } },
  });
  if (!manager) return null;

  const activeTenures = manager.tenures.filter((t) => t.startDate <= asOf && (!t.endDate || t.endDate >= asOf));
  if (!activeTenures.length) return null;
  const fundIds = activeTenures.map((t) => t.fundId);

  // Look back up to 24 months of the manager's actual portfolios.
  const since = new Date(Date.UTC(asOf.getUTCFullYear() - 2, asOf.getUTCMonth(), 1));
  const snapshots = await prisma.monthlyPortfolioSnapshot.findMany({
    where: { fundId: { in: fundIds }, periodEnd: { gte: since, lte: asOf }, isCurrent: true, validated: true, provenance },
    include: {
      holdings: {
        where: { assetType: "EQUITY", stockId: { not: null } },
        select: {
          portfolioWeight: true,
          stock: { select: { sectorId: true, marketCapBand: true, marketCapCr: true, sector: { select: { name: true } } } },
        },
      },
    },
    orderBy: { periodEnd: "asc" },
  });

  const months = new Set(snapshots.map((s) => s.periodEnd.toISOString().slice(0, 10)));
  const sampleMonths = months.size;
  if (sampleMonths === 0) return null;

  // --- style exposures, weight-averaged across all reported portfolios ------
  let totalWeight = 0;
  let cyclical = 0;
  let financial = 0;
  let growth = 0;
  let value = 0;
  let largeCap = 0;
  let midCap = 0;
  let smallCap = 0;

  for (const snap of snapshots) {
    for (const h of snap.holdings) {
      const w = h.portfolioWeight;
      totalWeight += w;
      const sector = h.stock?.sector?.name ?? "";
      if (CYCLICAL_SECTORS.includes(sector)) cyclical += w;
      if (FINANCIAL_SECTORS.includes(sector)) financial += w;
      if (GROWTH_SECTORS.includes(sector)) growth += w;
      if (VALUE_SECTORS.includes(sector)) value += w;
      const band = h.stock?.marketCapBand ?? bandFromCap(h.stock?.marketCapCr ?? null);
      if (band === "LARGE") largeCap += w;
      else if (band === "MID") midCap += w;
      else if (band === "SMALL") smallCap += w;
    }
  }
  if (totalWeight === 0) return null;

  const pct = (x: number) => (x / totalWeight) * 100;

  // --- concentration --------------------------------------------------------
  const latest = snapshots[snapshots.length - 1];
  const topWeights = [...latest.holdings.map((h) => h.portfolioWeight)].sort((a, b) => b - a).slice(0, 10);
  const top10 = sum(topWeights);
  const concentration = ramp(top10, 25, 70);

  // --- turnover -------------------------------------------------------------
  const txs = await prisma.managerTransaction.findMany({
    where: { managerId, periodEnd: { gte: since, lte: asOf }, provenance },
    select: { weightChangeBps: true, periodEnd: true, status: true },
  });
  const monthsCovered = Math.max(1, new Set(txs.map((t) => t.periodEnd.getTime())).size);
  const grossChangeBps = txs.reduce((a, t) => a + Math.abs(t.weightChangeBps), 0);
  // One-way annualised turnover: half of gross two-way change, annualised.
  const annualTurnoverPct = ((grossChangeBps / 100) / 2) * (12 / monthsCovered);
  const turnover = ramp(annualTurnoverPct, 5, 120);

  // --- average holding period ----------------------------------------------
  const avgHoldingMonths = annualTurnoverPct > 0 ? clamp((100 / annualTurnoverPct) * 12, 1, 120) : null;

  const tenureStart = activeTenures.reduce<Date | null>(
    (earliest, t) => (!earliest || t.startDate < earliest ? t.startDate : earliest),
    null,
  );

  const aumCr = activeTenures.reduce((a, t) => a + (t.fund.aumCr ?? 0), 0) || null;

  // Confidence rises with months of evidence; 18+ months is a solid fingerprint.
  const confidence = clamp(ramp(sampleMonths, 1, 18), 0, 100) / 100;

  return {
    // "Quality" proxied by large-cap, non-cyclical exposure — an inference, and
    // labelled as such in the UI.
    quality: clamp(0.6 * ramp(pct(largeCap), 20, 80) + 0.4 * (100 - ramp(pct(cyclical), 5, 45))),
    growth: ramp(pct(growth), 10, 60),
    value: ramp(pct(value), 10, 60),
    cyclicals: ramp(pct(cyclical), 3, 45),
    financials: ramp(pct(financial), 5, 45),
    midcapBias: ramp(pct(midCap), 3, 45),
    smallcapBias: ramp(pct(smallCap), 1, 30),
    concentration,
    turnover,
    avgHoldingMonths,
    tenureMonths: tenureStart ? monthsBetween(tenureStart, asOf) : null,
    fundsManaged: activeTenures.length,
    aumCr,
    sampleMonths,
    confidence,
  };
}

function bandFromCap(cap: number | null): "LARGE" | "MID" | "SMALL" | null {
  if (cap === null) return null;
  // Indian market-cap convention, in INR crore.
  if (cap >= 100000) return "LARGE";
  if (cap >= 25000) return "MID";
  return "SMALL";
}

export async function computeAndStoreManagerDna(asOf: Date, provenance: Provenance) {
  const managers = await prisma.fundManager.findMany({ where: { provenance }, select: { id: true } });
  let written = 0;
  for (const m of managers) {
    const dna = await computeManagerDna(m.id, asOf, provenance);
    if (!dna) continue;
    await prisma.managerDna.upsert({
      where: { managerId_asOf: { managerId: m.id, asOf } },
      create: { managerId: m.id, asOf, provenance, ...dna },
      update: { ...dna },
    });
    written++;
  }
  return { managers: written };
}

/** A manager's current highest-conviction positions, for the profile page. */
export async function managerConvictionPositions(managerId: string, periodEnd: Date, provenance: Provenance, limit = 12) {
  const tenures = await prisma.managerTenure.findMany({
    where: { managerId, startDate: { lte: periodEnd }, OR: [{ endDate: null }, { endDate: { gte: periodEnd } }] },
    select: { fundId: true },
  });
  const fundIds = tenures.map((t) => t.fundId);
  if (!fundIds.length) return [];

  const holdings = await prisma.fundHolding.findMany({
    where: { fundId: { in: fundIds }, snapshotDate: periodEnd, assetType: "EQUITY", stockId: { not: null }, provenance },
    orderBy: { portfolioWeight: "desc" },
    take: limit * 3,
    include: { stock: { select: { id: true, name: true, slug: true, nseSymbol: true } }, fund: { select: { shortName: true } } },
  });
  return holdings.slice(0, limit);
}

export { PositionStatus };
