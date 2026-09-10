import { PDFParse } from "pdf-parse";
import type { Table } from "./table";

/**
 * PDF extraction for AMC monthly portfolio disclosures.
 *
 * Primary engine: pdf-parse v2's geometric table detector (pdf.js text layer +
 * column clustering). Optional engine: the Python pdfplumber sidecar at
 * PDF_EXTRACTOR_URL, which handles ruled/borderless tables better on some AMC
 * templates. The sidecar is strictly optional — the pipeline never hard-depends
 * on a second runtime, and a sidecar failure downgrades rather than aborts.
 */

export type PdfExtraction = {
  tables: Table[];
  text: string;
  pages: number;
  engine: string;
};

export async function parsePdfTables(buf: Buffer): Promise<PdfExtraction> {
  const sidecar = process.env.PDF_EXTRACTOR_URL;
  if (sidecar) {
    try {
      return await extractViaSidecar(buf, sidecar);
    } catch (e) {
      console.warn(`[pdf] sidecar unavailable (${(e as Error).message}); falling back to built-in engine`);
    }
  }
  return extractBuiltIn(buf);
}

async function extractViaSidecar(buf: Buffer, url: string): Promise<PdfExtraction> {
  const res = await fetch(`${url.replace(/\/$/, "")}/extract`, {
    method: "POST",
    headers: { "content-type": "application/pdf" },
    body: new Uint8Array(buf),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`sidecar HTTP ${res.status}`);
  const json = (await res.json()) as {
    tables: Array<{ page: number; rows: (string | null)[][] }>;
    text?: string;
    pages?: number;
  };
  return {
    tables: json.tables.map((t) => ({ rows: t.rows, page: t.page })),
    text: json.text ?? "",
    pages: json.pages ?? 0,
    engine: "python-pdfplumber",
  };
}

async function extractBuiltIn(buf: Buffer): Promise<PdfExtraction> {
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    const [tableResult, textResult] = await Promise.all([parser.getTable(), parser.getText()]);
    const tables: Table[] = [];
    for (const page of tableResult.pages) {
      for (const t of page.tables) {
        if (t.length > 2) tables.push({ rows: t as Table["rows"], page: page.num });
      }
    }
    return {
      tables,
      text: textResult.text ?? "",
      pages: textResult.total ?? tableResult.total ?? 0,
      engine: "pdf-parse-v2",
    };
  } finally {
    await parser.destroy();
  }
}

/**
 * Some AMC PDFs are scans with no text layer. That must be detected loudly:
 * an empty text layer is a SCRAPER FAILURE, not an empty portfolio.
 */
export function looksLikeScannedPdf(x: PdfExtraction): boolean {
  return x.pages > 0 && x.text.replace(/\s/g, "").length < 200 * x.pages * 0.02;
}
