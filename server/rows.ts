// Pure conversions between API payloads, SQL rows and the record shape the app
// expects (the former SharePoint-connector shape). No I/O; unit-tested.
import { TEXT_MAX, type TableDef } from "../src/lib/data-schema";

export class BadRequest extends Error {
  readonly status = 400;
}

const SIMPLE_EQ = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s+eq\s+'((?:[^']|'')*)'\s*$/;

/** `Column eq 'text'` (the only filter the app uses) → column + value; anything else is rejected. */
export function parseFilter(def: TableDef, filter: unknown): { column: string; value: string } | null {
  if (filter === undefined || filter === null || String(filter).trim() === "") return null;
  const m = SIMPLE_EQ.exec(String(filter));
  if (!m) throw new BadRequest("Unsupported filter.");
  const column = m[1];
  if (!(column in def.columns)) throw new BadRequest("Unknown filter column.");
  return { column, value: m[2].replace(/''/g, "'") };
}

function coerce(column: string, type: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (type) {
    case "number": {
      const n = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
      if (String(value).trim() === "") return null;
      if (!Number.isFinite(n)) throw new BadRequest(`Column ${column} must be a number.`);
      return n;
    }
    case "bool":
      if (typeof value === "boolean") return value;
      if (/^(true|1|yes|sim|y|s)$/i.test(String(value).trim())) return true;
      if (/^(false|0|no|não|nao|n|)$/i.test(String(value).trim())) return false;
      throw new BadRequest(`Column ${column} must be true/false.`);
    case "choice": {
      const v = typeof value === "object" && value !== null && "Value" in value ? (value as { Value: unknown }).Value : value;
      if (v === null || v === undefined) return null;
      const s = String(v);
      if (s.length > TEXT_MAX) throw new BadRequest(`Column ${column} is too long.`);
      return s;
    }
    case "text": {
      if (typeof value === "object") throw new BadRequest(`Column ${column} must be text.`);
      const s = String(value);
      if (s.length > TEXT_MAX) throw new BadRequest(`Column ${column} is too long (max ${TEXT_MAX}).`);
      return s;
    }
    default: {
      if (typeof value === "object") throw new BadRequest(`Column ${column} must be text.`);
      const s = String(value);
      if (s.length > 2_000_000) throw new BadRequest(`Column ${column} is too long.`);
      return s;
    }
  }
}

/**
 * API write payload → validated column values. Unknown and read-only keys
 * (ID, Author, Created, `Tipo#Id`, …) are ignored, like the connector did.
 */
export function toColumnValues(def: TableDef, payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) throw new BadRequest("Body must be an object.");
  const out: Record<string, unknown> = {};
  for (const [column, type] of Object.entries(def.columns)) {
    if (!Object.hasOwn(payload, column)) continue;
    const value = Reflect.get(payload, column);
    if (value === undefined) continue;
    out[column] = coerce(column, type, value);
  }
  return out;
}

export interface StoredRow {
  ID: number;
  Created: Date | string | null;
  Modified: Date | string | null;
  CreatedByEmail: string | null;
  CreatedByName: string | null;
  ModifiedByEmail: string | null;
  ModifiedByName: string | null;
  [column: string]: unknown;
}

const iso = (d: Date | string | null) => (d instanceof Date ? d.toISOString() : d ?? undefined);
const person = (email: string | null, name: string | null) => ({
  "@odata.type": "#Microsoft.Azure.Connectors.SharePoint.SPListExpandedUser",
  Claims: email ? `i:0#.f|membership|${email}` : "",
  DisplayName: name ?? "",
  Email: email ?? "",
});

/** SQL row → the record shape the app reads (choice as { Value }, Author/Editor objects). */
export function toRecord(def: TableDef, row: StoredRow): Record<string, unknown> {
  const out: Record<string, unknown> = { ID: row.ID };
  for (const [column, type] of Object.entries(def.columns)) {
    const v = row[column];
    if (v === null || v === undefined) continue;
    out[column] = type === "choice" ? { Value: v } : type === "bool" ? Boolean(v) : v;
  }
  out.Created = iso(row.Created);
  out.Modified = iso(row.Modified);
  out.Author = person(row.CreatedByEmail, row.CreatedByName);
  out.Editor = person(row.ModifiedByEmail, row.ModifiedByName);
  return out;
}

/** Page size from `top` / `maxPageSize` (1..1000). */
export function pageSize(top: unknown, maxPageSize: unknown): number {
  const n = Number(maxPageSize ?? top ?? 200);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 1000) : 200;
}

/** Opaque paging cursor = last ID seen. */
export function parseCursor(skipToken: unknown): number {
  if (skipToken === undefined || skipToken === null || skipToken === "") return 0;
  const s = String(skipToken);
  if (!/^\d{1,10}$/.test(s)) throw new BadRequest("Invalid skipToken.");
  return Number(s);
}
