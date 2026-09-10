import { IssueSeverity } from "@prisma/client";
import type { RawHolding } from "./table";
import { normalizeSecurityName, cleanIsin, isValidIsin } from "@/lib/entity/normalize";

/**
 * DATA QUALITY RULES (spec §35).
 *
 * The pipeline never silently accepts a bad extraction. Every rule below either
 * rejects a row or raises a DataQualityIssue that surfaces on the Data Health
 * page. A snapshot that fails a CRITICAL rule is stored but marked
 * `validated: false` and excluded from every analytic.
 */

export type ValidationIssue = {
  rule: string;
  severity: IssueSeverity;
  message: string;
  context?: Record<string, unknown>;
};

export type ValidationResult = {
  issues: ValidationIssue[];
  /** Rows that survived row-level rules. */
  accepted: RawHolding[];
  rejected: Array<{ holding: RawHolding; reason: string }>;
  equityWeightSum: number;
  totalWeightSum: number;
  ok: boolean;
};

export type ValidationOptions = {
  /** Expected total weight of the whole portfolio, before tolerance. */
  expectedTotal?: number;
  /** Tolerance in percentage points around expectedTotal. */
  tolerance?: number;
  /** Minimum plausible holding count for an active equity scheme. */
  minHoldings?: number;
  /** Largest believable single-position weight. */
  maxSingleWeight?: number;
  /** Largest believable month-over-month weight jump, in bps. */
  maxWeightJumpBps?: number;
};

const DEFAULTS: Required<ValidationOptions> = {
  expectedTotal: 100,
  tolerance: 6,
  minHoldings: 10,
  maxSingleWeight: 25,
  maxWeightJumpBps: 900,
};

export function validateHoldings(raw: RawHolding[], options: ValidationOptions = {}): ValidationResult {
  const opts = { ...DEFAULTS, ...options };
  const issues: ValidationIssue[] = [];
  const accepted: RawHolding[] = [];
  const rejected: Array<{ holding: RawHolding; reason: string }> = [];
  const seen = new Map<string, RawHolding>();

  for (const h of raw) {
    // --- negative / impossible weights ------------------------------------
    if (h.weight !== null && h.weight < 0) {
      // Negative weights are legitimate only for short derivative legs, which
      // never reach this path (they are classified as DERIVATIVE earlier).
      issues.push({
        rule: "NEGATIVE_WEIGHT",
        severity: IssueSeverity.WARNING,
        message: `Negative weight ${h.weight} for "${h.rawName}"`,
        context: { rawName: h.rawName, weight: h.weight },
      });
      rejected.push({ holding: h, reason: "negative weight" });
      continue;
    }
    if (h.weight !== null && h.weight > opts.expectedTotal + opts.tolerance) {
      issues.push({
        rule: "IMPOSSIBLE_PERCENTAGE",
        severity: IssueSeverity.CRITICAL,
        message: `Weight ${h.weight}% exceeds portfolio total for "${h.rawName}" — column mapping is probably wrong`,
        context: { rawName: h.rawName, weight: h.weight },
      });
      rejected.push({ holding: h, reason: "weight > 100%" });
      continue;
    }
    if (h.weight !== null && h.weight > opts.maxSingleWeight) {
      issues.push({
        rule: "IMPLAUSIBLE_CONCENTRATION",
        severity: IssueSeverity.WARNING,
        message: `Single position weight ${h.weight}% in "${h.rawName}" exceeds the ${opts.maxSingleWeight}% plausibility bound`,
        context: { rawName: h.rawName, weight: h.weight },
      });
    }

    // --- security identifiers ---------------------------------------------
    const isin = cleanIsin(h.rawIsin);
    if (h.rawIsin && !isin) {
      issues.push({
        rule: "MALFORMED_ISIN",
        severity: IssueSeverity.WARNING,
        message: `Unparseable ISIN "${h.rawIsin}" for "${h.rawName}"`,
        context: { rawName: h.rawName, rawIsin: h.rawIsin },
      });
    } else if (isin && !isValidIsin(isin)) {
      issues.push({
        rule: "ISIN_CHECKSUM_FAILED",
        severity: IssueSeverity.WARNING,
        message: `ISIN "${isin}" fails its check digit for "${h.rawName}"`,
        context: { rawName: h.rawName, isin },
      });
    }

    // --- duplicates --------------------------------------------------------
    const key = `${isin ?? ""}|${normalizeSecurityName(h.rawName)}`;
    const prior = seen.get(key);
    if (prior) {
      // Genuine duplicates happen when a PDF page header repeats. Identical
      // weights => de-duplicate. Different weights => the extraction is wrong.
      if (prior.weight === h.weight && prior.quantity === h.quantity) {
        issues.push({
          rule: "DUPLICATE_HOLDING_DEDUPED",
          severity: IssueSeverity.INFO,
          message: `Repeated identical row for "${h.rawName}" collapsed`,
          context: { rawName: h.rawName },
        });
      } else {
        issues.push({
          rule: "DUPLICATE_HOLDING_CONFLICT",
          severity: IssueSeverity.CRITICAL,
          message: `"${h.rawName}" appears twice with different values (${prior.weight} vs ${h.weight})`,
          context: { rawName: h.rawName, first: prior.weight, second: h.weight },
        });
      }
      rejected.push({ holding: h, reason: "duplicate" });
      continue;
    }
    seen.set(key, h);
    accepted.push(h);
  }

  const equityWeightSum = round4(accepted.reduce((a, h) => a + (h.weight ?? 0), 0));
  const totalWeightSum = round4(raw.reduce((a, h) => a + (h.weight ?? 0), 0));

  // --- portfolio-level rules ----------------------------------------------
  if (accepted.length < opts.minHoldings) {
    issues.push({
      rule: "TOO_FEW_HOLDINGS",
      severity: IssueSeverity.CRITICAL,
      message: `Only ${accepted.length} holdings extracted (expected at least ${opts.minHoldings}) — extraction likely truncated`,
      context: { count: accepted.length },
    });
  }

  const lo = opts.expectedTotal - opts.tolerance;
  const hi = opts.expectedTotal + opts.tolerance;
  if (totalWeightSum < lo || totalWeightSum > hi) {
    issues.push({
      rule: "WEIGHT_SUM_OUT_OF_RANGE",
      severity: IssueSeverity.CRITICAL,
      message: `Portfolio weights sum to ${totalWeightSum.toFixed(2)}% (expected ${lo}–${hi}%) — SCRAPER FAILURE, MANUAL REVIEW REQUIRED`,
      context: { totalWeightSum, expected: opts.expectedTotal, tolerance: opts.tolerance },
    });
  }

  const missingWeights = accepted.filter((h) => h.weight === null).length;
  if (missingWeights > 0) {
    issues.push({
      rule: "MISSING_WEIGHTS",
      severity: missingWeights > accepted.length * 0.1 ? IssueSeverity.CRITICAL : IssueSeverity.WARNING,
      message: `${missingWeights} of ${accepted.length} holdings have no weight`,
      context: { missingWeights, total: accepted.length },
    });
  }

  const ok = !issues.some((i) => i.severity === IssueSeverity.CRITICAL);
  return { issues, accepted, rejected, equityWeightSum, totalWeightSum, ok };
}

/**
 * Cross-period rule: a position that jumps implausibly between months usually
 * means the two snapshots were parsed with different column mappings, or the
 * scheme was merged. Flag it; never silently emit a monster "signal".
 */
export function validateWeightJump(
  rawName: string,
  previousWeight: number,
  currentWeight: number,
  maxJumpBps = DEFAULTS.maxWeightJumpBps,
): ValidationIssue | null {
  const jump = Math.abs(currentWeight - previousWeight) * 100;
  if (jump <= maxJumpBps) return null;
  return {
    rule: "UNEXPLAINED_HUGE_CHANGE",
    severity: IssueSeverity.WARNING,
    message: `"${rawName}" moved ${Math.round(jump)} bps in one month (${previousWeight.toFixed(2)}% → ${currentWeight.toFixed(2)}%) — verify against source`,
    context: { rawName, previousWeight, currentWeight, jumpBps: jump },
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
