// CSV parsing and column matching for the admin import screen (data exported
// from the old SharePoint lists). Pure functions — covered by tests/csv-import.test.ts.
import type { ColumnType } from "./data-schema";

export interface CsvTable {
  headers: string[];
  rows: string[][];
}

/** RFC 4180 CSV: quoted fields, "" escapes, CRLF/LF, UTF-8 BOM; `,`, `;` or tab (detected). */
export function parseCsv(text: string): CsvTable {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = [",", ";", "\t"].reduce((best, s) => (countOutsideQuotes(firstLine, s) > countOutsideQuotes(firstLine, best) ? s : best));
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      out.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    out.push(row);
  }
  const nonEmpty = out.filter((r) => r.some((v) => v.trim() !== ""));
  const [headers = [], ...rows] = nonEmpty;
  return { headers: headers.map((h) => h.trim()), rows };
}

function countOutsideQuotes(line: string, ch: string): number {
  let n = 0;
  let q = false;
  for (const c of line) {
    if (c === '"') q = !q;
    else if (c === ch && !q) n++;
  }
  return n;
}

const normKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

const ALIASES: Record<string, string[]> = { Title: ["title", "titulo", "nomedoitem"] };

/** For each table column, the index of the matching CSV header (or -1). */
export function autoMatch(columns: string[], headers: string[]): Record<string, number> {
  const keys = headers.map(normKey);
  const out: Record<string, number> = {};
  for (const col of columns) {
    const wanted = [normKey(col), ...(ALIASES[col] ?? [])];
    out[col] = keys.findIndex((k) => wanted.includes(k));
  }
  return out;
}

/** Converts a CSV cell to the value the API expects (null = empty). */
export function convertCell(type: ColumnType, raw: string): string | number | boolean | null {
  const v = raw.trim();
  if (v === "") return null;
  if (type === "number") {
    // "1.234,5" / "1,234.5" / "12,5" → 1234.5 / 1234.5 / 12.5
    let s = v.replace(/\s/g, "");
    if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else s = s.replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : v; // the server rejects non-numbers with the row number
  }
  if (type === "bool") {
    if (/^(true|1|yes|sim|verdadeiro|y|s)$/i.test(v)) return true;
    if (/^(false|0|no|não|nao|falso|n)$/i.test(v)) return false;
    return v;
  }
  return type === "longtext" ? raw : v;
}

export function buildRows(
  table: CsvTable,
  columns: Record<string, ColumnType>,
  mapping: Record<string, number>,
): Record<string, string | number | boolean | null>[] {
  return table.rows.map((r) => {
    const rec: Record<string, string | number | boolean | null> = {};
    for (const [col, type] of Object.entries(columns)) {
      const idx = mapping[col] ?? -1;
      if (idx >= 0) rec[col] = convertCell(type, r[idx] ?? "");
    }
    return rec;
  });
}
