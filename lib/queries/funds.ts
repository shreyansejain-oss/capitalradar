import { cache } from "react";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";

export const getFundTable = cache(async (periodEnd: Date) => {
  const provenance = activeProvenance();
  const funds = await prisma.fund.findMany({
    where: { provenance, active: true },
    include: {
      house: { select: { shortName: true, name: true } },
      qualityScores: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1 },
      performances: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1 },
      snapshots: { where: { periodEnd, isCurrent: true }, take: 1, select: { holdingsCount: true, equityWeightSum: true } },
      tenures: { where: { OR: [{ endDate: null }, { endDate: { gte: periodEnd } }] }, include: { manager: { select: { name: true, slug: true } } } },
    },
  });

  const activity = await prisma.fundTransaction.groupBy({
    by: ["fundId", "status"],
    where: { periodEnd, provenance },
    _count: { _all: true },
  });
  const actByFund = new Map<string, { added: number; reduced: number; initiated: number; exited: number }>();
  for (const a of activity) {
    const cur = actByFund.get(a.fundId) ?? { added: 0, reduced: 0, initiated: 0, exited: 0 };
    if (a.status === "ADDED") cur.added = a._count._all;
    if (a.status === "REDUCED") cur.reduced = a._count._all;
    if (a.status === "INITIATED") cur.initiated = a._count._all;
    if (a.status === "EXITED") cur.exited = a._count._all;
    actByFund.set(a.fundId, cur);
  }

  return funds.map((f) => {
    const act = actByFund.get(f.id) ?? { added: 0, reduced: 0, initiated: 0, exited: 0 };
    const perf = f.performances[0];
    return {
      id: f.id,
      name: f.name,
      shortName: f.shortName,
      house: f.house.shortName,
      category: f.category as string,
      aumCr: f.aumCr,
      expenseRatio: f.expenseRatio,
      quality: f.qualityScores[0]?.score ?? null,
      qualityConfidence: f.qualityScores[0]?.confidence ?? null,
      return1y: perf?.return1y ?? null,
      alpha3y: perf?.alpha3y ?? null,
      alpha5y: perf?.alpha5y ?? null,
      downsideCapture: perf?.downsideCapture ?? null,
      sharpe: perf?.sharpe ?? null,
      maxDrawdown: perf?.maxDrawdown ?? null,
      holdings: f.snapshots[0]?.holdingsCount ?? null,
      equityWeight: f.snapshots[0]?.equityWeightSum ?? null,
      managers: f.tenures.map((t) => ({ name: t.manager.name, slug: t.manager.slug })),
      ...act,
      turnoverActions: act.added + act.reduced + act.initiated + act.exited,
    };
  });
});

export type FundRow = Awaited<ReturnType<typeof getFundTable>>[number];

export const getFundDetail = cache(async (fundId: string, periodEnd: Date) => {
  const provenance = activeProvenance();
  const fund = await prisma.fund.findFirst({
    where: { id: fundId, provenance },
    include: {
      house: true,
      qualityScores: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1 },
      performances: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1 },
      tenures: { where: { OR: [{ endDate: null }, { endDate: { gte: periodEnd } }] }, include: { manager: true } },
    },
  });
  if (!fund) return null;

  const [snapshot, transactions, sectorExposure, navHistory] = await Promise.all([
    prisma.monthlyPortfolioSnapshot.findFirst({
      where: { fundId, periodEnd, isCurrent: true },
      include: {
        holdings: {
          where: { assetType: "EQUITY", stockId: { not: null } },
          orderBy: { portfolioWeight: "desc" },
          include: { stock: { select: { name: true, nseSymbol: true, slug: true, sector: { select: { name: true } } } } },
        },
      },
    }),
    prisma.fundTransaction.findMany({
      where: { fundId, periodEnd, provenance },
      orderBy: { weightChangeBps: "desc" },
      include: { stock: { select: { name: true, nseSymbol: true, slug: true } } },
    }),
    prisma.sectorExposure.findMany({
      where: { fundId, periodEnd, provenance },
      orderBy: { weight: "desc" },
      include: { sector: { select: { name: true } } },
    }),
    prisma.fundNav.findMany({ where: { fundId, provenance }, orderBy: { date: "asc" }, select: { date: true, nav: true } }),
  ]);

  // Month-end NAV sampling for the performance chart.
  const monthly = new Map<string, { date: Date; nav: number }>();
  for (const n of navHistory) monthly.set(`${n.date.getUTCFullYear()}-${n.date.getUTCMonth()}`, n);

  return {
    fund,
    snapshot,
    holdings: snapshot?.holdings ?? [],
    buys: transactions.filter((t) => t.status === "ADDED" || t.status === "INITIATED"),
    sells: transactions.filter((t) => t.status === "REDUCED" || t.status === "EXITED").reverse(),
    sectorExposure,
    navSeries: [...monthly.values()].map((n) => ({ period: n.date.toISOString().slice(0, 10), price: Number(n.nav.toFixed(2)) })),
  };
});

export const getManagerTable = cache(async (periodEnd: Date) => {
  const provenance = activeProvenance();
  const managers = await prisma.fundManager.findMany({
    where: { provenance },
    include: {
      house: { select: { shortName: true, name: true } },
      dna: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1 },
      tenures: {
        where: { OR: [{ endDate: null }, { endDate: { gte: periodEnd } }] },
        include: {
          fund: {
            select: {
              id: true, shortName: true, category: true, aumCr: true,
              qualityScores: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1, select: { score: true } },
            },
          },
        },
      },
    },
  });

  return managers.map((m) => {
    const dna = m.dna[0];
    const qualities = m.tenures.map((t) => t.fund.qualityScores[0]?.score).filter((q): q is number => q !== undefined);
    return {
      id: m.id,
      slug: m.slug,
      name: m.name,
      house: m.house.shortName,
      since: m.since,
      fundsManaged: m.tenures.length,
      aumCr: m.tenures.reduce((a, t) => a + (t.fund.aumCr ?? 0), 0),
      avgFundQuality: qualities.length ? qualities.reduce((a, b) => a + b, 0) / qualities.length : null,
      tenureMonths: dna?.tenureMonths ?? null,
      concentration: dna?.concentration ?? null,
      turnover: dna?.turnover ?? null,
      midcapBias: dna?.midcapBias ?? null,
      smallcapBias: dna?.smallcapBias ?? null,
      quality: dna?.quality ?? null,
      confidence: dna?.confidence ?? 0,
      funds: m.tenures.map((t) => ({ id: t.fund.id, name: t.fund.shortName, category: t.fund.category as string })),
    };
  });
});

export type ManagerRow = Awaited<ReturnType<typeof getManagerTable>>[number];

export const getManagerDetail = cache(async (slug: string, periodEnd: Date) => {
  const provenance = activeProvenance();
  const manager = await prisma.fundManager.findFirst({
    where: { slug, provenance },
    include: {
      house: true,
      dna: { where: { asOf: { lte: periodEnd } }, orderBy: { asOf: "desc" }, take: 1 },
      tenures: { include: { fund: { include: { qualityScores: { orderBy: { asOf: "desc" }, take: 1 } } } } },
    },
  });
  if (!manager) return null;

  const fundIds = manager.tenures.map((t) => t.fundId);
  const [transactions, topHoldings] = await Promise.all([
    prisma.managerTransaction.findMany({
      where: { managerId: manager.id, periodEnd, provenance },
      orderBy: { weightChangeBps: "desc" },
      include: { stock: { select: { name: true, nseSymbol: true, slug: true } } },
    }),
    prisma.fundHolding.findMany({
      where: { fundId: { in: fundIds }, snapshotDate: periodEnd, assetType: "EQUITY", stockId: { not: null }, provenance },
      orderBy: { portfolioWeight: "desc" },
      take: 20,
      include: {
        stock: { select: { name: true, nseSymbol: true, slug: true, sector: { select: { name: true } } } },
        fund: { select: { shortName: true } },
      },
    }),
  ]);

  return {
    manager,
    dna: manager.dna[0] ?? null,
    buys: transactions.filter((t) => t.status === "ADDED" || t.status === "INITIATED").slice(0, 12),
    sells: transactions.filter((t) => t.status === "REDUCED" || t.status === "EXITED").reverse().slice(0, 12),
    topHoldings,
  };
});
