/**
 * Generic table model. Every source format (CSV / XLS / XLSX / PDF / HTML) is
 * reduced to `Table` and then interpreted by ONE portfolio interpreter. That is
 * what keeps 20 AMC adapters from becoming 20 bespoke parsers.
 */
export type Cell = string | number | null;
export type Table = { rows: Cell[][]; sheet?: string; page?: number };

export const PARSER_VERSION = "1.2.0";

export function cellToString(c: Cell): string {
  if (c === null || c === undefined) return "";
  return String(c).replace(/ /g, " ").trim();
}

/** Parse Indian-formatted numerics: "1,23,456.78", "(1,234)" = negative, "12.3%". */
export function toNumber(c: Cell): number | null {
  if (c === null || c === undefined) return null;
  if (typeof c === "number") return Number.isFinite(c) ? c : null;
  let s = String(c).trim();
  if (!s || s === "-" || s === "--" || /^n\.?a\.?$/i.test(s)) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[₹%\s]/g, "").replace(/,/g, "");
  if (s.startsWith("-")) {
    neg = true;
    s = s.slice(1);
  }
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

// --------------------------------------------------------------- column map

export type ColumnRole =
  | "name"
  | "isin"
  | "industry"
  | "quantity"
  | "marketValue"
  | "weight"
  | "yieldCol"
  | "rating";

const HEADER_PATTERNS: Array<{ role: ColumnRole; re: RegExp; priority: number }> = [
  { role: "isin", re: /\bisin\b/i, priority: 10 },
  { role: "name", re: /name of (the )?(instrument|security|company|holding)|instrument name|security name|^\s*(company|scrip|stock|security|instrument|particulars)\s*$/i, priority: 9 },
  { role: "industry", re: /industry|sector|rating\s*\/\s*industry|industry\s*\/\s*rating|classification/i, priority: 8 },
  { role: "quantity", re: /quantity|no\.? of (shares|units)|shares held|^qty\b|units held/i, priority: 8 },
  { role: "marketValue", re: /market\s*\/?\s*fair value|market value|fair value|value\s*\(?\s*(rs|₹|inr)|amount\s*\(?\s*(rs|₹|inr)|mkt\.? value|value in lac|value \(in|exposure\s*\/?\s*market value/i, priority: 7 },
  { role: "weight", re: /%\s*(to|of)\s*(net asset|nav|aum|total)|percentage of (aum|nav|net asset)|% of net asset|% to nav|weight|% holding|\bnav ?%|\b% ?age\b/i, priority: 7 },
  { role: "yieldCol", re: /\byield\b|ytm/i, priority: 3 },
  { role: "rating", re: /^\s*rating\s*$/i, priority: 3 },
];

export type ColumnMap = Partial<Record<ColumnRole, number>>;

export type HeaderDetection = {
  headerRow: number;
  map: ColumnMap;
  score: number;
};

/**
 * Find the header row by scoring candidate rows against known header labels.
 * PDF/XLS files put titles, disclaimers and blank rows above the real header, so
 * we scan the first 40 rows rather than assuming row 0.
 */
export function detectHeader(table: Table, maxScan = 40): HeaderDetection | null {
  let best: HeaderDetection | null = null;
  const limit = Math.min(maxScan, table.rows.length);

  for (let r = 0; r < limit; r++) {
    const row = table.rows[r];
    if (!row) continue;
    const map: ColumnMap = {};
    const taken = new Set<ColumnRole>();
    let score = 0;

    for (let c = 0; c < row.length; c++) {
      const text = cellToString(row[c]);
      if (!text || text.length > 90) continue;
      for (const p of HEADER_PATTERNS) {
        if (taken.has(p.role)) continue;
        if (p.re.test(text)) {
          map[p.role] = c;
          taken.add(p.role);
          score += p.priority;
          break;
        }
      }
    }

    // A portfolio header must at minimum identify the security and its weight.
    if (map.name !== undefined && (map.weight !== undefined || map.marketValue !== undefined)) {
      if (!best || score > best.score) best = { headerRow: r, map, score };
    }
  }
  return best;
}

/** Fallback for headerless PDF fragments: infer roles from data shape. */
export function inferColumnsFromData(table: Table, startRow: number): ColumnMap | null {
  const sample = table.rows.slice(startRow, startRow + 25).filter((r) => r && r.length >= 3);
  if (sample.length < 5) return null;
  const width = Math.max(...sample.map((r) => r.length));
  const map: ColumnMap = {};

  let bestTextCol = -1;
  let bestTextScore = 0;
  for (let c = 0; c < width; c++) {
    const vals = sample.map((r) => cellToString(r[c] ?? ""));
    const textish = vals.filter((v) => v.length > 6 && /[A-Za-z]{4,}/.test(v)).length;
    if (textish > bestTextScore) {
      bestTextScore = textish;
      bestTextCol = c;
    }
    if (vals.some((v) => /^IN[EF][A-Z0-9]{9}[0-9]$/i.test(v))) map.isin = c;
  }
  if (bestTextCol < 0 || bestTextScore < sample.length * 0.5) return null;
  map.name = bestTextCol;

  // The weight column is the numeric column whose values plausibly sum to <= 100.
  let bestWeightCol = -1;
  let bestWeightSum = Infinity;
  for (let c = 0; c < width; c++) {
    if (c === map.name || c === map.isin) continue;
    const nums = sample.map((r) => toNumber(r[c] ?? null)).filter((n): n is number => n !== null);
    if (nums.length < sample.length * 0.6) continue;
    if (nums.some((n) => n < 0 || n > 100)) continue;
    const s = nums.reduce((a, b) => a + b, 0);
    if (s > 0 && s < bestWeightSum) {
      bestWeightSum = s;
      bestWeightCol = c;
    }
  }
  if (bestWeightCol >= 0) map.weight = bestWeightCol;
  return map.weight !== undefined ? map : null;
}

// ----------------------------------------------------------- row extraction

export type RawHolding = {
  rawName: string;
  rawIsin: string | null;
  industry: string | null;
  quantity: number | null;
  marketValue: number | null;
  weight: number | null;
  sourceRow: number;
};

const SECTION_HEADINGS =
  /^\s*(equity (&|and) equity related|listed\s*\/?\s*awaiting listing|unlisted|debt instruments?|money market instruments?|derivatives?|mutual fund units?|other(s)?|cash (&|and)|net (current )?assets?|grand total|sub ?total|total)\b/i;

export function extractHoldings(table: Table, map: ColumnMap, startRow: number): RawHolding[] {
  const out: RawHolding[] = [];
  for (let r = startRow; r < table.rows.length; r++) {
    const row = table.rows[r];
    if (!row) continue;
    const rawName = cellToString(row[map.name!] ?? "");
    if (!rawName) continue;
    if (SECTION_HEADINGS.test(rawName)) continue;
    // Serial-number-only or footnote rows.
    if (/^\d+(\.\d+)?$/.test(rawName)) continue;
    if (rawName.length < 2) continue;

    const weight = map.weight !== undefined ? toNumber(row[map.weight] ?? null) : null;
    const marketValue = map.marketValue !== undefined ? toNumber(row[map.marketValue] ?? null) : null;
    const quantity = map.quantity !== undefined ? toNumber(row[map.quantity] ?? null) : null;

    // A holding row must carry at least one quantitative field.
    if (weight === null && marketValue === null && quantity === null) continue;

    out.push({
      rawName,
      rawIsin: map.isin !== undefined ? (cellToString(row[map.isin] ?? "").toUpperCase() || null) : null,
      industry: map.industry !== undefined ? (cellToString(row[map.industry] ?? "") || null) : null,
      quantity,
      marketValue,
      weight,
      sourceRow: r,
    });
  }
  return out;
}

/** One-call convenience: table -> holdings, or null when the shape is unknown. */
export function interpretPortfolioTable(table: Table): { holdings: RawHolding[]; map: ColumnMap; headerRow: number } | null {
  const header = detectHeader(table);
  if (header) {
    const holdings = extractHoldings(table, header.map, header.headerRow + 1);
    if (holdings.length) return { holdings, map: header.map, headerRow: header.headerRow };
  }
  const inferred = inferColumnsFromData(table, 0);
  if (inferred) {
    const holdings = extractHoldings(table, inferred, 0);
    if (holdings.length) return { holdings, map: inferred, headerRow: -1 };
  }
  return null;
}
