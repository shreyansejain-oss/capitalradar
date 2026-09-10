import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { activeProvenance } from "@/lib/provenance";

/** Structured entity search backing the command palette. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 1) return NextResponse.json({ hits: [] });

  const provenance = activeProvenance();
  const contains = { contains: q, mode: "insensitive" as const };

  const [stocks, funds, managers, sectors] = await Promise.all([
    prisma.stock.findMany({
      where: { provenance, listed: true, OR: [{ name: contains }, { nseSymbol: contains }] },
      take: 7,
      select: { name: true, nseSymbol: true, slug: true, sector: { select: { name: true } } },
    }),
    prisma.fund.findMany({
      where: { provenance, OR: [{ name: contains }, { shortName: contains }] },
      take: 5,
      select: { id: true, name: true, category: true, house: { select: { shortName: true } } },
    }),
    prisma.fundManager.findMany({
      where: { provenance, name: contains },
      take: 4,
      select: { slug: true, name: true, house: { select: { name: true } } },
    }),
    prisma.sector.findMany({ where: { name: contains }, take: 3, select: { id: true, name: true } }),
  ]);

  return NextResponse.json({
    hits: [
      ...stocks.map((s) => ({
        type: "stock" as const,
        label: s.nseSymbol ?? s.name,
        sublabel: `${s.name}${s.sector ? ` · ${s.sector.name}` : ""}`,
        href: `/stocks/${s.slug}`,
      })),
      ...funds.map((f) => ({
        type: "fund" as const,
        label: f.name,
        sublabel: `${f.house.shortName} · ${f.category.replace(/_/g, " ")}`,
        href: `/funds/${f.id}`,
      })),
      ...managers.map((m) => ({
        type: "manager" as const,
        label: m.name,
        sublabel: m.house.name,
        href: `/managers/${m.slug}`,
      })),
      ...sectors.map((s) => ({
        type: "sector" as const,
        label: s.name,
        sublabel: "Sector rotation",
        href: `/sectors/${s.id}`,
      })),
    ],
  });
}
