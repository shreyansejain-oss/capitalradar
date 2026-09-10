import { AssetType, Prisma, Provenance, ResolutionMethod, type Stock } from "@prisma/client";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/util/slug";
import {
  classifyAssetType,
  cleanIsin,
  isTotalRow,
  isValidIsin,
  normalizeSecurityName,
  similarity,
} from "./normalize";

/**
 * ENTITY RESOLUTION LAYER (spec §36)
 *
 * Precedence, highest confidence first:
 *   1. ISIN exact match            — authoritative
 *   2. Alias table (learned)       — a mapping we have already accepted
 *   3. NSE symbol / BSE code exact
 *   4. Normalized-name exact
 *   5. Fuzzy, only above a strict threshold AND only when the best candidate is
 *      clearly ahead of the runner-up. Otherwise the row is parked in
 *      UnresolvedSecurity for manual review.
 *
 * Creation policy: a new canonical Stock is only minted when a VALID ISIN is
 * present. Name-only rows are never allowed to create companies — that is how
 * duplicate/garbage entities get into a database.
 */

export const FUZZY_ACCEPT = 0.9;
export const FUZZY_MARGIN = 0.06; // best must beat runner-up by this much

export type ResolutionInput = {
  rawName: string;
  isin?: string | null;
  /** Optional hints some AMC files provide. */
  symbol?: string | null;
  sectorName?: string | null;
};

export type ResolutionResult = {
  stock: Stock | null;
  method: ResolutionMethod;
  confidence: number;
  assetType: AssetType;
  reason?: string;
};

type Candidate = { id: string; normalizedName: string; name: string };

/** In-process cache; ingestion resolves tens of thousands of rows per run. */
let candidateCache: Candidate[] | null = null;
let cacheStamp = 0;
const CACHE_TTL_MS = 60_000;

export function invalidateResolutionCache() {
  candidateCache = null;
}

async function candidates(): Promise<Candidate[]> {
  const now = Date.now();
  if (candidateCache && now - cacheStamp < CACHE_TTL_MS) return candidateCache;
  candidateCache = await prisma.stock.findMany({
    select: { id: true, normalizedName: true, name: true },
  });
  cacheStamp = now;
  return candidateCache;
}

export async function resolveSecurity(
  input: ResolutionInput,
  opts: { provenance?: Provenance; createFromIsin?: boolean } = {},
): Promise<ResolutionResult> {
  const provenance = opts.provenance ?? Provenance.LIVE;
  const createFromIsin = opts.createFromIsin ?? true;
  const rawName = (input.rawName || "").trim();
  const isin = cleanIsin(input.isin);
  const assetType = classifyAssetType(rawName, isin);

  if (!rawName || isTotalRow(rawName)) {
    return { stock: null, method: ResolutionMethod.UNRESOLVED, confidence: 0, assetType: AssetType.OTHER, reason: "aggregate row" };
  }
  if (assetType !== AssetType.EQUITY) {
    return { stock: null, method: ResolutionMethod.UNRESOLVED, confidence: 1, assetType, reason: "non-equity instrument" };
  }

  const normalized = normalizeSecurityName(rawName);
  if (!normalized) {
    return { stock: null, method: ResolutionMethod.UNRESOLVED, confidence: 0, assetType, reason: "empty after normalization" };
  }

  // 1. ISIN ------------------------------------------------------------------
  if (isin && isValidIsin(isin)) {
    const byIsin = await prisma.stock.findUnique({ where: { isin } });
    if (byIsin) {
      await learnAlias(byIsin.id, rawName, normalized, isin, ResolutionMethod.ISIN, 1);
      return { stock: byIsin, method: ResolutionMethod.ISIN, confidence: 1, assetType };
    }
  }

  // 2. Learned alias ---------------------------------------------------------
  const alias = await prisma.stockAlias.findFirst({
    where: { normalized, OR: [{ isin: isin ?? null }, { isin: null }] },
    orderBy: [{ verified: "desc" }, { confidence: "desc" }],
    include: { stock: true },
  });
  if (alias?.stock) {
    await prisma.stockAlias.update({ where: { id: alias.id }, data: { hits: { increment: 1 } } });
    return { stock: alias.stock, method: ResolutionMethod.ALIAS_TABLE, confidence: alias.confidence, assetType };
  }

  // 3. Symbol / BSE code -----------------------------------------------------
  if (input.symbol) {
    const sym = input.symbol.trim().toUpperCase();
    const bySym = await prisma.stock.findFirst({ where: { OR: [{ nseSymbol: sym }, { bseCode: sym }] } });
    if (bySym) {
      await learnAlias(bySym.id, rawName, normalized, isin, ResolutionMethod.NSE_SYMBOL, 0.99);
      return { stock: bySym, method: ResolutionMethod.NSE_SYMBOL, confidence: 0.99, assetType };
    }
  }

  // 4. Exact normalized name -------------------------------------------------
  const byName = await prisma.stock.findUnique({ where: { normalizedName: normalized } });
  if (byName) {
    await learnAlias(byName.id, rawName, normalized, isin, ResolutionMethod.NORMALIZED_NAME, 0.97);
    return { stock: byName, method: ResolutionMethod.NORMALIZED_NAME, confidence: 0.97, assetType };
  }

  // 5. Fuzzy, with a margin requirement --------------------------------------
  const pool = await candidates();
  let best: { c: Candidate; s: number } | null = null;
  let second = 0;
  for (const c of pool) {
    const s = similarity(normalized, c.normalizedName);
    if (!best || s > best.s) {
      second = best?.s ?? 0;
      best = { c, s };
    } else if (s > second) {
      second = s;
    }
  }

  if (best && best.s >= FUZZY_ACCEPT && best.s - second >= FUZZY_MARGIN) {
    const stock = await prisma.stock.findUnique({ where: { id: best.c.id } });
    if (stock) {
      await learnAlias(stock.id, rawName, normalized, isin, ResolutionMethod.FUZZY, best.s);
      return { stock, method: ResolutionMethod.FUZZY, confidence: best.s, assetType };
    }
  }

  // 6. Mint a new canonical stock — ONLY on a valid ISIN. ---------------------
  if (isin && isValidIsin(isin) && createFromIsin) {
    const created = await createStockFromIsin(rawName, normalized, isin, provenance, input.sectorName);
    await learnAlias(created.id, rawName, normalized, isin, ResolutionMethod.ISIN, 1);
    invalidateResolutionCache();
    return { stock: created, method: ResolutionMethod.ISIN, confidence: 1, assetType };
  }

  // 7. Park for review. We do NOT guess. -------------------------------------
  await prisma.unresolvedSecurity.upsert({
    where: { normalized },
    create: {
      rawName,
      normalized,
      isin,
      assetType,
      bestGuessStockId: best?.c.id ?? null,
      bestGuessScore: best?.s ?? null,
    },
    update: { hits: { increment: 1 }, lastSeenAt: new Date(), bestGuessScore: best?.s ?? null },
  });

  return {
    stock: null,
    method: ResolutionMethod.UNRESOLVED,
    confidence: best?.s ?? 0,
    assetType,
    reason: best ? `best candidate "${best.c.name}" scored ${best.s.toFixed(3)} (below accept threshold or margin)` : "no candidate",
  };
}

async function createStockFromIsin(
  rawName: string,
  normalized: string,
  isin: string,
  provenance: Provenance,
  sectorName?: string | null,
): Promise<Stock> {
  let sectorId: string | undefined;
  if (sectorName) {
    const sector = await prisma.sector.upsert({
      where: { name: sectorName },
      create: { name: sectorName },
      update: {},
    });
    sectorId = sector.id;
  }
  const displayName = titleCase(rawName);
  let slug = slugify(displayName);
  // Slugs are unique; disambiguate deterministically with the ISIN tail.
  const clash = await prisma.stock.findUnique({ where: { slug } });
  if (clash) slug = `${slug}-${isin.slice(-4).toLowerCase()}`;

  return prisma.stock.create({
    data: { isin, name: displayName, normalizedName: normalized, slug, sectorId, provenance },
  });
}

async function learnAlias(
  stockId: string,
  rawName: string,
  normalized: string,
  isin: string | null,
  method: ResolutionMethod,
  confidence: number,
) {
  try {
    await prisma.stockAlias.upsert({
      where: { normalized_isin: { normalized, isin: isin ?? "" } },
      create: { stockId, rawName, normalized, isin, method, confidence, verified: confidence >= 0.99 },
      update: { hits: { increment: 1 } },
    });
  } catch (e) {
    // Composite-unique with a nullable column: fall back to a find-then-create.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return;
    const existing = await prisma.stockAlias.findFirst({ where: { normalized, stockId } });
    if (existing) {
      await prisma.stockAlias.update({ where: { id: existing.id }, data: { hits: { increment: 1 } } });
    } else {
      await prisma.stockAlias.create({
        data: { stockId, rawName, normalized, isin, method, confidence, verified: confidence >= 0.99 },
      });
    }
  }
}

export function titleCase(s: string): string {
  const KEEP_UPPER = new Set(["HDFC", "ICICI", "SBI", "L&T", "ITC", "TCS", "NTPC", "ONGC", "BPCL", "IOC", "HCL", "IT", "CDSL", "BSE", "NSE", "IRCTC", "LIC", "PVR", "MRF", "GAIL", "IDFC", "RBL", "AU", "KPIT", "PB", "MCX", "KFIN", "CAMS"]);
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => {
      const u = w.toUpperCase().replace(/[^A-Z&]/g, "");
      if (KEEP_UPPER.has(u)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}
