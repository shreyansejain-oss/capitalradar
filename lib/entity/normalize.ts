import { AssetType } from "@prisma/client";

/**
 * Security-name normalization.
 *
 * Monthly portfolio files spell the same company a dozen ways:
 *   RELIANCE / Reliance Industries Ltd. / RELIANCE INDUSTRIES LIMITED
 * Normalization is deliberately conservative: it strips only unambiguous
 * corporate-form suffixes and punctuation. It never strips geography tokens
 * ("India" in "Bosch India" is part of the name), and never truncates.
 */

const CORPORATE_SUFFIXES = [
  "LIMITED", "LTD", "LTD.", "PLC",
  "PRIVATE", "PVT", "PVT.",
  "CORPORATION", "CORP", "CORP.",
  "INCORPORATED", "INC", "INC.",
  "COMPANY", "CO", "CO.",
];

/** Rows in a portfolio file that are not tradeable listed equity. */
const NON_EQUITY_PATTERNS: Array<{ re: RegExp; type: AssetType }> = [
  { re: /\bTREPS\b|TRI[- ]?PARTY REPO|TRIPARTY REPO/i, type: AssetType.CASH },
  { re: /NET (CURRENT ASSET|RECEIVABLE|PAYABLE)|CASH (&|AND) CASH EQUIVALENT|CBLO|CASH MARGIN/i, type: AssetType.CASH },
  { re: /\bT[- ]?BILL\b|TREASURY BILL|GOVERNMENT (OF INDIA )?SECURIT|\bGOI\b|\bGSEC\b|\bSDL\b|STATE DEVELOPMENT LOAN/i, type: AssetType.DEBT },
  { re: /\b(NCD|CP|CD)\b|COMMERCIAL PAPER|CERTIFICATE OF DEPOSIT|DEBENTURE|BOND(S)?\b|ZERO COUPON/i, type: AssetType.DEBT },
  { re: /\bFUTURE(S)?\b|\bOPTION(S)?\b|\bCALL\b|\bPUT\b|INDEX FUT|STOCK FUT/i, type: AssetType.DERIVATIVE },
  { re: /MUTUAL FUND UNIT|\bETF\b|EXCHANGE TRADED FUND|LIQUID FUND|OVERNIGHT FUND|INDEX FUND/i, type: AssetType.MF_UNIT },
  { re: /\bREIT\b|\bINVIT\b|INFRASTRUCTURE INVESTMENT TRUST|REAL ESTATE INVESTMENT TRUST/i, type: AssetType.REIT_INVIT },
  { re: /^(TOTAL|GRAND TOTAL|SUB TOTAL|SUBTOTAL|NET ASSETS?|EQUITY (&|AND) EQUITY RELATED|OTHERS?)\b/i, type: AssetType.OTHER },
];

export function classifyAssetType(rawName: string, isin?: string | null): AssetType {
  const name = (rawName || "").trim();
  // ISIN prefixes are authoritative where present: INE/INF/IN9 are the Indian
  // equity/MF/depository-receipt ranges.
  if (isin && /^INF/i.test(isin)) return AssetType.MF_UNIT;
  for (const p of NON_EQUITY_PATTERNS) if (p.re.test(name)) return p.type;
  if (isin && /^INE/i.test(isin)) return AssetType.EQUITY;
  return AssetType.EQUITY;
}

/** True for rows that are aggregate lines rather than securities. */
export function isTotalRow(rawName: string): boolean {
  return /^\s*(grand\s+)?(sub\s*)?total\b|^\s*net\s+assets?\b|^\s*portfolio\s+total\b/i.test(rawName || "");
}

export function normalizeSecurityName(raw: string): string {
  if (!raw) return "";
  let s = raw.toUpperCase();

  // Strip trailing parenthetical qualifiers: "(EQUITY)", "(PARTLY PAID)".
  s = s.replace(/\((?:EQUITY|PARTLY PAID|FULLY PAID|RIGHTS?|WARRANTS?|DEMERGED|NEW)\)/g, " ");
  s = s.replace(/[.,'"`]/g, " ");
  s = s.replace(/&/g, " AND ");
  s = s.replace(/[^A-Z0-9 ]+/g, " ");
  s = s.replace(/\s+/g, " ").trim();

  // Drop leading "THE".
  s = s.replace(/^THE\s+/, "");

  // Peel trailing corporate-form tokens, repeatedly ("... CO LTD").
  let tokens = s.split(" ");
  let changed = true;
  while (changed && tokens.length > 1) {
    changed = false;
    const last = tokens[tokens.length - 1];
    if (CORPORATE_SUFFIXES.includes(last)) {
      tokens = tokens.slice(0, -1);
      changed = true;
    }
  }
  s = tokens.join(" ");

  // Common orthographic variants seen across AMC files.
  s = s
    .replace(/\bINDS\b/g, "INDUSTRIES")
    .replace(/\bINDST\b/g, "INDUSTRIES")
    .replace(/\bSERV\b/g, "SERVICES")
    .replace(/\bTECHNO\b/g, "TECHNOLOGIES")
    .replace(/\bTECH\b/g, "TECHNOLOGIES")
    .replace(/\bMFG\b/g, "MANUFACTURING")
    .replace(/\bINTL\b/g, "INTERNATIONAL")
    .replace(/\bFIN\b/g, "FINANCE")
    .replace(/\bBK\b/g, "BANK");

  return s.replace(/\s+/g, " ").trim();
}

/** ISIN structural + check-digit validation (ISO 6166). */
export function isValidIsin(isin: string | null | undefined): boolean {
  if (!isin) return false;
  const s = isin.trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s)) return false;
  const digits = s
    .slice(0, 11)
    .split("")
    .map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55)))
    .join("");
  let sum = 0;
  let double = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return (10 - (sum % 10)) % 10 === Number(s[11]);
}

export function cleanIsin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = String(raw).toUpperCase().match(/\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------- similarity

export function tokenSet(s: string): Set<string> {
  return new Set(s.split(" ").filter(Boolean));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const jac = jaccard(tokenSet(a), tokenSet(b));
  // Prefix containment matters a lot here: "RELIANCE" vs "RELIANCE INDUSTRIES".
  const contain = a.startsWith(b) || b.startsWith(a) ? 1 : 0;
  return 0.45 * lev + 0.4 * jac + 0.15 * contain;
}
