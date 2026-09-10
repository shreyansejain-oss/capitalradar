import { AmcPortfolioAdapter, type AmcAdapterConfig } from "./base-amc";
import { AmfiNavAdapter } from "./amfi-nav";
import type { SourceAdapter } from "./types";

/**
 * SCRAPER REGISTRY (spec §26)
 *
 * Each AMC is a configuration of the shared engine, not a separate script.
 * Disclosure URLs are the AMC's own public "monthly portfolio disclosure" page,
 * which SEBI requires every AMC to publish. Verify each URL and the site's terms
 * before enabling it: `enabled` defaults to false for exactly that reason, and
 * SCRAPING.md documents the check-list an operator must complete first.
 */

export type RegistryEntry = {
  adapter: SourceAdapter;
  /** Operator must explicitly enable a source after reviewing its terms. */
  enabledByDefault: boolean;
  notes?: string;
};

const AMC_CONFIGS: AmcAdapterConfig[] = [
  {
    key: "hdfc.portfolio",
    name: "HDFC Mutual Fund — monthly portfolio",
    houseShortName: "HDFC",
    baseUrl: "https://www.hdfcfund.com",
    disclosureUrl: "https://www.hdfcfund.com/statutory-disclosure/portfolio",
    requireTokens: ["portfolio"],
    excludeTokens: ["fortnight"],
  },
  {
    key: "nippon.portfolio",
    name: "Nippon India Mutual Fund — monthly portfolio",
    houseShortName: "NIPPON",
    baseUrl: "https://mf.nipponindiaim.com",
    disclosureUrl: "https://mf.nipponindiaim.com/investor-service/downloads/factsheet-portfolio",
    requireTokens: ["portfolio"],
    excludeTokens: ["fortnight"],
  },
  {
    key: "ppfas.portfolio",
    name: "PPFAS Mutual Fund — monthly portfolio",
    houseShortName: "PPFAS",
    baseUrl: "https://amc.ppfas.com",
    disclosureUrl: "https://amc.ppfas.com/schemes/parag-parikh-flexi-cap-fund/monthly-portfolio-disclosure/",
    requireTokens: ["portfolio"],
  },
  {
    key: "sbi.portfolio",
    name: "SBI Mutual Fund — monthly portfolio",
    houseShortName: "SBI",
    baseUrl: "https://www.sbimf.com",
    disclosureUrl: "https://www.sbimf.com/docs/default-source/monthly-portfolio",
    requireTokens: ["portfolio"],
    excludeTokens: ["fortnight"],
  },
  {
    key: "icici.portfolio",
    name: "ICICI Prudential Mutual Fund — monthly portfolio",
    houseShortName: "ICICIPRU",
    baseUrl: "https://www.icicipruamc.com",
    disclosureUrl: "https://www.icicipruamc.com/downloads/portfolio-disclosure",
    requireTokens: ["portfolio"],
    excludeTokens: ["fortnight"],
  },
  {
    key: "kotak.portfolio",
    name: "Kotak Mahindra Mutual Fund — monthly portfolio",
    houseShortName: "KOTAK",
    baseUrl: "https://www.kotakmf.com",
    disclosureUrl: "https://www.kotakmf.com/Information/forms-and-downloads",
    requireTokens: ["portfolio"],
    excludeTokens: ["fortnight"],
  },
  {
    key: "axis.portfolio",
    name: "Axis Mutual Fund — monthly portfolio",
    houseShortName: "AXIS",
    baseUrl: "https://www.axismf.com",
    disclosureUrl: "https://www.axismf.com/statutory-disclosures",
    requireTokens: ["portfolio"],
    excludeTokens: ["fortnight"],
  },
  {
    key: "mirae.portfolio",
    name: "Mirae Asset Mutual Fund — monthly portfolio",
    houseShortName: "MIRAE",
    baseUrl: "https://www.miraeassetmf.co.in",
    disclosureUrl: "https://www.miraeassetmf.co.in/downloads/portfolio",
    requireTokens: ["portfolio"],
  },
  {
    key: "motilal.portfolio",
    name: "Motilal Oswal Mutual Fund — monthly portfolio",
    houseShortName: "MOTILAL",
    baseUrl: "https://www.motilaloswalmf.com",
    disclosureUrl: "https://www.motilaloswalmf.com/downloads/mutual-fund",
    requireTokens: ["portfolio"],
  },
  {
    key: "quant.portfolio",
    name: "Quant Mutual Fund — monthly portfolio",
    houseShortName: "QUANT",
    baseUrl: "https://quantmutual.com",
    disclosureUrl: "https://quantmutual.com/statutory-disclosure",
    requireTokens: ["portfolio"],
  },
  {
    key: "canara.portfolio",
    name: "Canara Robeco Mutual Fund — monthly portfolio",
    houseShortName: "CANARA",
    baseUrl: "https://www.canararobeco.com",
    disclosureUrl: "https://www.canararobeco.com/downloads/portfolio-disclosures",
    requireTokens: ["portfolio"],
  },
  {
    key: "dsp.portfolio",
    name: "DSP Mutual Fund — monthly portfolio",
    houseShortName: "DSP",
    baseUrl: "https://www.dspim.com",
    disclosureUrl: "https://www.dspim.com/downloads/portfolio-disclosure",
    requireTokens: ["portfolio"],
  },
];

export const registry: RegistryEntry[] = [
  {
    adapter: new AmfiNavAdapter(),
    enabledByDefault: true,
    notes: "AMFI publishes NAVAll.txt for public consumption; it is the scheme master for the universe.",
  },
  ...AMC_CONFIGS.map((c) => ({
    adapter: new AmcPortfolioAdapter(c) as SourceAdapter,
    enabledByDefault: false,
    notes: "Verify the disclosure URL and the AMC's terms of use before enabling. See SCRAPING.md.",
  })),
];

export function getAdapter(key: string): SourceAdapter | null {
  return registry.find((r) => r.adapter.key === key)?.adapter ?? null;
}

export function listAdapters(): SourceAdapter[] {
  return registry.map((r) => r.adapter);
}
