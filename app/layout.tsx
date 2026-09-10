import type { Metadata } from "next";
import "./globals.css";
import { TopNav } from "@/components/layout/TopNav";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { dataMode } from "@/lib/provenance";
import { getLatestPeriod } from "@/lib/queries/common";

export const metadata: Metadata = {
  title: "MF Alpha Radar — Follow the money",
  description:
    "Institutional intelligence on where India's best mutual fund managers are accumulating, exiting and rotating capital.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const mode = dataMode();
  const latest = await getLatestPeriod().catch(() => null);

  return (
    <html lang="en">
      <body className="antialiased min-h-screen bg-base">
        {mode.demo && <DemoBanner />}
        <TopNav latestPeriod={latest?.periodEnd ?? null} updatedAt={latest?.updatedAt ?? null} />
        <main className="mx-auto w-full max-w-[1600px] px-5 pb-24 pt-6 lg:px-8">{children}</main>
        <CommandPalette />
      </body>
    </html>
  );
}
