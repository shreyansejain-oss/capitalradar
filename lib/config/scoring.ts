/**
 * SCORING CONFIGURATION
 *
 * Every proprietary score in MF ALPHA RADAR is a weighted blend of named,
 * individually-computable components. The weights live here (and can be
 * overridden per-deployment via the EngineConfig table) so that:
 *   1. the UI can render the exact methodology next to every score, and
 *   2. a historical score stays reproducible — the weight vector actually used
 *      is persisted alongside each stored score.
 *
 * No score is ever a magic number. See SCORING.md.
 */

export type WeightVector = Record<string, number>;

export const FUND_QUALITY_WEIGHTS = {
  alpha3y: 0.25,
  alpha5y: 0.2,
  downsideProtection: 0.15,
  consistency: 0.15,
  rollingReturnSuccess: 0.1,
  portfolioQuality: 0.1,
  recentMomentum: 0.05,
} as const;

export const ACCUMULATION_WEIGHTS = {
  /** How many high-quality funds increased exposure. */
  qualityFundsBuying: 0.3,
  /** Magnitude of the aggregate weight increase. */
  aggregateWeightIncrease: 0.2,
  /** Fresh initiations — the strongest single act of conviction. */
  newInitiations: 0.15,
  /** Persistence across consecutive months. */
  persistence: 0.1,
  /** Quality of the funds involved, weighted by their score. */
  fundQuality: 0.1,
  /** Quality of the managers involved. */
  managerQuality: 0.05,
  /** Breadth across fund categories. */
  categoryBreadth: 0.05,
  /** Reduction in selling pressure vs prior month. */
  sellingPressureRelief: 0.05,
} as const;

export const SMART_MONEY_WEIGHTS = {
  fundQuality: 0.3,
  managerQuality: 0.2,
  positionChangeSize: 0.2,
  consistency: 0.15,
  historicalSkill: 0.1,
  concentration: 0.05,
} as const;

export const CONSENSUS_WEIGHTS = {
  /** Ownership breadth — how widely held. */
  ownership: 0.35,
  /** Net conviction — buyers minus sellers, weighted. */
  netConviction: 0.4,
  /** Depth: average weight among owners. */
  convictionDepth: 0.25,
} as const;

export const SECTOR_MOMENTUM_WEIGHTS = {
  weightChange1m: 0.35,
  trend3m: 0.25,
  trend6m: 0.15,
  netFundParticipation: 0.15,
  breadth: 0.1,
} as const;

/** Thresholds used by the lifecycle-stage classifier (spec §9). */
export const LIFECYCLE_THRESHOLDS = {
  /** Below this many owners a stock is still undiscovered by the universe. */
  discoveryMaxOwners: 4,
  /** Ownership breadth below which a directionless name is still under-owned. */
  discoveryBreadthPct: 10,
  /** Ownership breadth (% of eligible universe) above which a name is consensus. */
  consensusBreadthPct: 38,
  /** Breadth above which it is crowded. */
  crowdedBreadthPct: 58,
  /** Aggregate weight change that counts as meaningful accumulation, in bps. */
  meaningfulAccumulationBps: 4,
  /** Aggregate weight change that counts as meaningful distribution, in bps. */
  meaningfulDistributionBps: -4,
  /** Consecutive months of accumulation that mark acceleration. */
  accelerationMonths: 2,
  /** Net buyer ratio above which conviction is accelerating. */
  accelerationNetBuyerRatio: 0.5,
} as const;

export const SIGNAL_THRESHOLDS = {
  strongAccumulationScore: 70,
  distributionScore: 65,
  earlySignalScore: 65,
  disagreementScore: 60,
  crowdingScore: 70,
} as const;

/** Position-classification tolerance: below this, a change is noise, not a trade. */
export const POSITION_NOISE_BPS = 2;

export type ScoringConfig = {
  fundQuality: WeightVector;
  accumulation: WeightVector;
  smartMoney: WeightVector;
  consensus: WeightVector;
  sectorMomentum: WeightVector;
  lifecycle: typeof LIFECYCLE_THRESHOLDS;
  signals: typeof SIGNAL_THRESHOLDS;
  positionNoiseBps: number;
};

export const DEFAULT_SCORING: ScoringConfig = {
  fundQuality: { ...FUND_QUALITY_WEIGHTS },
  accumulation: { ...ACCUMULATION_WEIGHTS },
  smartMoney: { ...SMART_MONEY_WEIGHTS },
  consensus: { ...CONSENSUS_WEIGHTS },
  sectorMomentum: { ...SECTOR_MOMENTUM_WEIGHTS },
  lifecycle: LIFECYCLE_THRESHOLDS,
  signals: SIGNAL_THRESHOLDS,
  positionNoiseBps: POSITION_NOISE_BPS,
};

/** Component contributions, retained so the UI can show the arithmetic. */
export type ScoreBreakdown = {
  total: number;
  components: Array<{
    key: string;
    label: string;
    /** Raw 0-100 component score. */
    value: number;
    weight: number;
    /** value * weight — what it actually contributed to the total. */
    contribution: number;
    /** Plain-English statement of the underlying fact. */
    detail?: string;
  }>;
  /** Inputs that were unavailable; each one lowers confidence. */
  missing?: string[];
  confidence: number;
};

export function blend(
  components: Array<{ key: string; label: string; value: number | null; detail?: string }>,
  weights: WeightVector,
): ScoreBreakdown {
  const present = components.filter((c) => c.value !== null && Number.isFinite(c.value));
  const missing = components.filter((c) => c.value === null || !Number.isFinite(c.value as number)).map((c) => c.key);

  // Renormalize over available components so a missing input does not silently
  // drag the score to zero — but record it and lower the confidence.
  const availableWeight = present.reduce((a, c) => a + (weights[c.key] ?? 0), 0);
  const scale = availableWeight > 0 ? 1 / availableWeight : 0;

  const out = present.map((c) => {
    const w = (weights[c.key] ?? 0) * scale;
    return {
      key: c.key,
      label: c.label,
      value: Math.max(0, Math.min(100, c.value as number)),
      weight: w,
      contribution: Math.max(0, Math.min(100, c.value as number)) * w,
      detail: c.detail,
    };
  });

  const total = out.reduce((a, c) => a + c.contribution, 0);
  return {
    total: Math.round(total * 10) / 10,
    components: out,
    missing: missing.length ? missing : undefined,
    confidence: Math.round(availableWeight * 100) / 100,
  };
}
