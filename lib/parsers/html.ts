import * as cheerio from "cheerio";
import type { Table } from "./table";

/** Extract every <table> in a page, expanding colspan so column indices stay aligned. */
export function parseHtmlTables(html: string): Table[] {
  const $ = cheerio.load(html);
  const out: Table[] = [];
  $("table").each((ti, el) => {
    const rows: (string | null)[][] = [];
    $(el)
      .find("tr")
      .each((_, tr) => {
        const cells: (string | null)[] = [];
        $(tr)
          .find("th,td")
          .each((_, td) => {
            const text = $(td).text().replace(/\s+/g, " ").trim();
            const span = Number($(td).attr("colspan") ?? 1) || 1;
            cells.push(text || null);
            for (let s = 1; s < span; s++) cells.push(null);
          });
        if (cells.length) rows.push(cells);
      });
    if (rows.length > 1) out.push({ rows, sheet: `table[${ti}]` });
  });
  return out;
}

/** Collect candidate portfolio-file links from an AMC disclosure page. */
export function extractFileLinks(html: string, baseUrl: string): Array<{ url: string; text: string; ext: string }> {
  const $ = cheerio.load(html);
  const out: Array<{ url: string; text: string; ext: string }> = [];
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href")!;
    const m = href.match(/\.(pdf|xlsx?|csv|zip)(\?|$)/i);
    if (!m) return;
    let abs: string;
    try {
      abs = new URL(href, baseUrl).toString();
    } catch {
      return;
    }
    out.push({ url: abs, text: $(a).text().replace(/\s+/g, " ").trim(), ext: m[1].toLowerCase() });
  });
  return out;
}
