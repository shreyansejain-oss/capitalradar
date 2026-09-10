import { Provenance } from "@prisma/client";

/**
 * DEMO_MODE is the hard boundary between simulated and real data.
 *
 * Rule 38 of the product spec: mock data must never be mixed with production
 * data. We enforce that at the storage layer (every fact row carries a
 * `provenance` column) and at the query layer (every read filters on the
 * active provenance). There is no code path that reads both.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "1" || process.env.DEMO_MODE === "true";
}

export function activeProvenance(): Provenance {
  return isDemoMode() ? Provenance.DEMO : Provenance.LIVE;
}

export type DataMode = {
  demo: boolean;
  provenance: Provenance;
  label: string;
};

export function dataMode(): DataMode {
  const demo = isDemoMode();
  return {
    demo,
    provenance: demo ? Provenance.DEMO : Provenance.LIVE,
    label: demo ? "SIMULATED DATA" : "LIVE DATA",
  };
}
