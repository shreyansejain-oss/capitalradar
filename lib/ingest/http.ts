import robotsParser from "robots-parser";

/**
 * Polite, auditable HTTP client for the acquisition layer.
 *
 * Guarantees, per spec §2/§27:
 *   - honours robots.txt (fetched once per host, cached)
 *   - per-host rate limiting with jitter
 *   - exponential backoff with retry, and Retry-After compliance
 *   - conditional requests (ETag / Last-Modified) so unchanged files are not
 *     re-downloaded
 *   - an honest, identifying User-Agent with a contact address
 *   - never touches authentication, CAPTCHAs, paywalls or access controls: a
 *     401/403 is a terminal, reportable outcome, never something to work around
 */

export type FetchOutcome = {
  ok: boolean;
  status: number | null;
  body: Buffer | null;
  contentType: string | null;
  etag: string | null;
  lastModified: string | null;
  url: string;
  finalUrl: string | null;
  fetchedAt: Date;
  attempts: number;
  notModified: boolean;
  error?: string;
  /** Set when robots.txt disallows the path — we stop, we do not proceed. */
  blockedByRobots?: boolean;
};

const DEFAULT_UA = "MFAlphaRadar/1.0 (+research)";
const lastRequestAt = new Map<string, number>();
const robotsCache = new Map<string, { allowed: (url: string, ua: string) => boolean; fetchedAt: number }>();
const ROBOTS_TTL_MS = 6 * 60 * 60 * 1000;

export function userAgent(): string {
  const base = process.env.SCRAPER_USER_AGENT || DEFAULT_UA;
  const contact = process.env.SCRAPER_CONTACT;
  return contact ? `${base} contact=${contact}` : base;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function respectRateLimit(host: string, rateLimitMs: number) {
  const last = lastRequestAt.get(host) ?? 0;
  const elapsed = Date.now() - last;
  const jitter = Math.random() * 400;
  const wait = rateLimitMs + jitter - elapsed;
  if (wait > 0) await sleep(wait);
  lastRequestAt.set(host, Date.now());
}

export async function isAllowedByRobots(targetUrl: string): Promise<boolean> {
  let u: URL;
  try {
    u = new URL(targetUrl);
  } catch {
    return false;
  }
  const origin = u.origin;
  const cached = robotsCache.get(origin);
  if (cached && Date.now() - cached.fetchedAt < ROBOTS_TTL_MS) {
    return cached.allowed(targetUrl, userAgent());
  }

  const robotsUrl = `${origin}/robots.txt`;
  try {
    const res = await fetch(robotsUrl, {
      headers: { "user-agent": userAgent() },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      // No robots.txt (404) means no restrictions. A 5xx means we cannot know —
      // treat as disallowed rather than assuming permission.
      const permissive = res.status === 404 || res.status === 410;
      const allowed = () => permissive;
      robotsCache.set(origin, { allowed, fetchedAt: Date.now() });
      return permissive;
    }
    const txt = await res.text();
    const robots = robotsParser(robotsUrl, txt);
    const allowed = (url: string, ua: string) => robots.isAllowed(url, ua) !== false;
    robotsCache.set(origin, { allowed, fetchedAt: Date.now() });
    return allowed(targetUrl, userAgent());
  } catch {
    // Network failure fetching robots.txt: do not assume permission.
    return false;
  }
}

export type FetchOptions = {
  rateLimitMs?: number;
  maxRetries?: number;
  timeoutMs?: number;
  etag?: string | null;
  lastModified?: string | null;
  /** Only for hosts where robots.txt is known-irrelevant (e.g. local fixtures). */
  skipRobots?: boolean;
  headers?: Record<string, string>;
};

export async function politeFetch(url: string, options: FetchOptions = {}): Promise<FetchOutcome> {
  const rateLimitMs = options.rateLimitMs ?? Number(process.env.SCRAPER_DEFAULT_RATE_LIMIT_MS ?? 2000);
  const maxRetries = options.maxRetries ?? Number(process.env.SCRAPER_MAX_RETRIES ?? 4);
  const timeoutMs = options.timeoutMs ?? 60_000;
  const base: FetchOutcome = {
    ok: false, status: null, body: null, contentType: null, etag: null,
    lastModified: null, url, finalUrl: null, fetchedAt: new Date(), attempts: 0, notModified: false,
  };

  let host: string;
  try {
    host = new URL(url).host;
  } catch {
    return { ...base, error: `invalid URL: ${url}` };
  }

  if (!options.skipRobots) {
    const allowed = await isAllowedByRobots(url);
    if (!allowed) {
      return { ...base, error: "disallowed by robots.txt", blockedByRobots: true };
    }
  }

  let attempt = 0;
  let lastError = "";
  while (attempt < maxRetries) {
    attempt++;
    await respectRateLimit(host, rateLimitMs);
    try {
      const headers: Record<string, string> = {
        "user-agent": userAgent(),
        accept: "*/*",
        ...options.headers,
      };
      if (options.etag) headers["if-none-match"] = options.etag;
      if (options.lastModified) headers["if-modified-since"] = options.lastModified;

      const res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });

      if (res.status === 304) {
        return { ...base, ok: true, status: 304, attempts: attempt, notModified: true, finalUrl: res.url };
      }

      // Authentication / authorization walls are terminal by policy.
      if (res.status === 401 || res.status === 403) {
        return {
          ...base,
          status: res.status,
          attempts: attempt,
          finalUrl: res.url,
          error: `access controlled (HTTP ${res.status}) — not bypassed by design`,
        };
      }

      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(60_000, 2 ** attempt * 1000) + Math.random() * 500;
        lastError = `HTTP ${res.status}`;
        if (attempt < maxRetries) {
          await sleep(backoff);
          continue;
        }
        return { ...base, status: res.status, attempts: attempt, finalUrl: res.url, error: lastError };
      }

      if (!res.ok) {
        return { ...base, status: res.status, attempts: attempt, finalUrl: res.url, error: `HTTP ${res.status}` };
      }

      const buf = Buffer.from(await res.arrayBuffer());
      return {
        ok: true,
        status: res.status,
        body: buf,
        contentType: res.headers.get("content-type"),
        etag: res.headers.get("etag"),
        lastModified: res.headers.get("last-modified"),
        url,
        finalUrl: res.url,
        fetchedAt: new Date(),
        attempts: attempt,
        notModified: false,
      };
    } catch (e) {
      lastError = (e as Error).message;
      if (attempt < maxRetries) {
        await sleep(Math.min(60_000, 2 ** attempt * 1000) + Math.random() * 500);
        continue;
      }
    }
  }
  return { ...base, attempts: attempt, error: lastError || "exhausted retries" };
}

/** Map a URL / content-type to our FileType enum value. */
export function detectFileType(url: string, contentType: string | null): "CSV" | "XLS" | "XLSX" | "PDF" | "HTML" | "JSON" | "TXT" | "ZIP" | "UNKNOWN" {
  const ct = (contentType ?? "").toLowerCase();
  const path = url.split("?")[0].toLowerCase();
  if (path.endsWith(".pdf") || ct.includes("application/pdf")) return "PDF";
  if (path.endsWith(".xlsx") || ct.includes("spreadsheetml")) return "XLSX";
  if (path.endsWith(".xls") || ct.includes("ms-excel")) return "XLS";
  if (path.endsWith(".csv") || ct.includes("text/csv")) return "CSV";
  if (path.endsWith(".zip") || ct.includes("zip")) return "ZIP";
  if (path.endsWith(".json") || ct.includes("application/json")) return "JSON";
  if (path.endsWith(".txt") || ct.includes("text/plain")) return "TXT";
  if (ct.includes("text/html") || path.endsWith(".htm") || path.endsWith(".html")) return "HTML";
  return "UNKNOWN";
}
