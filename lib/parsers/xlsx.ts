import * as XLSX from "xlsx";
import type { Table } from "./table";

/** Reads .xls and .xlsx. Every sheet becomes its own Table; the interpreter
 *  picks whichever sheets actually contain a portfolio. */
export function parseWorkbook(buf: Buffer): Table[] {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: false, cellNF: false, cellText: false });
  const out: Table[] = [];
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false,
    });
    if (rows.length) out.push({ rows: rows as Table["rows"], sheet: name });
  }
  return out;
}
