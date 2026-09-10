import type { SourceKind } from "@prisma/client";
import type { JobContext } from "../job";

export type AdapterRunOptions = {
  /** Month-end being targeted. */
  periodEnd: Date;
  /** Re-download and re-parse even if the artifact hash is unchanged. */
  force?: boolean;
  /** Cap on files per run, to keep a first run polite. */
  maxFiles?: number;
  dryRun?: boolean;
};

export type AdapterResult = {
  status: string;
  snapshotsCreated: number;
  fundsCovered: number;
  filesFetched: number;
  messages: string[];
};

export interface SourceAdapter {
  /** Stable key, also the DataSource.key and artifact-store namespace. */
  readonly key: string;
  readonly name: string;
  readonly kind: SourceKind;
  readonly parserVersion: string;
  readonly baseUrl: string;
  /** AMC short name this adapter feeds, when applicable. */
  readonly houseShortName?: string;
  readonly rateLimitMs?: number;
  readonly expectedLagDays?: number;
  run(ctx: JobContext, options: AdapterRunOptions): Promise<AdapterResult>;
}
