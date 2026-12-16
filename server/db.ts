// Azure SQL access: connection pool, idempotent schema creation, and the
// parameterized queries behind the API. Every identifier comes from
// src/lib/data-schema.ts (never from the request); every value is a parameter.
import sql from "mssql";
import { TABLES, TEXT_MAX, type TableDef } from "../src/lib/data-schema";
import { config } from "./config";

let poolPromise: Promise<sql.ConnectionPool> | null = null;

export function pool(): Promise<sql.ConnectionPool> {
  if (!poolPromise) {
    const p = new sql.ConnectionPool({
      server: config.sql.server,
      database: config.sql.database,
      user: config.sql.user,
      password: config.sql.password,
      options: { encrypt: true, trustServerCertificate: false },
      pool: { max: 10, min: 0, idleTimeoutMillis: 30_000 },
    });
    poolPromise = p.connect();
    poolPromise.catch(() => (poolPromise = null));
  }
  return poolPromise;
}

/**
 * A request on the shared pool. Every statement this module runs is built by
 * `statementText` (identifiers checked against src/lib/data-schema.ts) or is a
 * fixed literal; every value is bound with `request.input(...)`.
 */
async function newRequest(): Promise<sql.Request> {
  return (await pool()).request();
}

const q = (name: string) => `[${name.replace(/]/g, "]]")}]`;

const SQL_TYPE: Record<string, string> = {
  text: `NVARCHAR(${TEXT_MAX})`,
  choice: `NVARCHAR(${TEXT_MAX})`,
  longtext: "NVARCHAR(MAX)",
  number: "FLOAT",
  bool: "BIT",
};

const AUDIT_COLUMNS =
  "[Created] DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), [Modified] DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), " +
  `[CreatedByEmail] NVARCHAR(${TEXT_MAX}) NULL, [CreatedByName] NVARCHAR(${TEXT_MAX}) NULL, ` +
  `[ModifiedByEmail] NVARCHAR(${TEXT_MAX}) NULL, [ModifiedByName] NVARCHAR(${TEXT_MAX}) NULL`;

/** DDL statements that create any missing table, column and index (safe to re-run). */
export function schemaStatements(): string[] {
  const out: string[] = [];
  for (const def of Object.values(TABLES)) {
    const t = q(def.table);
    const cols = Object.entries(def.columns)
      .map(([c, type]) => `${q(c)} ${SQL_TYPE[type]} NULL`)
      .join(", ");
    out.push(
      `IF OBJECT_ID(N'dbo.${def.table}', N'U') IS NULL CREATE TABLE dbo.${t} ([ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY, ${cols}, ${AUDIT_COLUMNS});`,
    );
    for (const [c, type] of Object.entries(def.columns)) {
      out.push(`IF COL_LENGTH(N'dbo.${def.table}', N'${c}') IS NULL ALTER TABLE dbo.${t} ADD ${q(c)} ${SQL_TYPE[type]} NULL;`);
    }
    for (const c of def.indexed) {
      const ix = `IX_${def.table}_${c}`;
      out.push(
        `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${ix}' AND object_id = OBJECT_ID(N'dbo.${def.table}')) CREATE INDEX ${q(ix)} ON dbo.${t} (${q(c)});`,
      );
    }
  }
  out.push(
    `IF OBJECT_ID(N'dbo.Usuarios', N'U') IS NULL CREATE TABLE dbo.[Usuarios] ([Email] NVARCHAR(${TEXT_MAX}) NOT NULL PRIMARY KEY, [Nome] NVARCHAR(${TEXT_MAX}) NULL, [UltimoAcesso] DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());`,
  );
  return out;
}

export async function ensureSchema(): Promise<void> {
  const p = await pool();
  for (const stmt of schemaStatements()) await p.request().batch(stmt);
}

// ---------- queries ----------

export type Where = { sql: string; bind: (r: sql.Request) => void };
const none: Where = { sql: "", bind: () => {} };

/** `[col] IN (@p0, @p1…)` over a list of strings (empty list → never true). */
export function inList(column: string, values: string[], prefix: string): Where {
  if (!values.length) return { sql: "1 = 0", bind: () => {} };
  const names = values.map((_, i) => `@${prefix}${i}`);
  return {
    sql: `${q(column)} IN (${names.join(", ")})`,
    bind: (r) => values.forEach((v, i) => r.input(`${prefix}${i}`, sql.NVarChar(TEXT_MAX), v)),
  };
}

/** Child rows of studies whose plant is in `plants`. */
export function studyInPlants(plants: string[]): Where {
  const inner = inList("Planta", plants, "sp");
  return { sql: `[ChaveDimensionamento] IN (SELECT [Chave] FROM dbo.[Dimensionamentos] WHERE ${inner.sql})`, bind: inner.bind };
}

export function eq(column: string, value: string, name: string): Where {
  return { sql: `${q(column)} = @${name}`, bind: (r) => r.input(name, sql.NVarChar(TEXT_MAX), value) };
}

const and = (parts: Where[]): Where => {
  const real = parts.filter((p) => p.sql);
  if (!real.length) return none;
  return { sql: real.map((p) => `(${p.sql})`).join(" AND "), bind: (r) => real.forEach((p) => p.bind(r)) };
};

// ---------- statement text ----------
// SQL text is assembled only here, from identifiers in src/lib/data-schema.ts
// (table and column names, never request data) and @parameter placeholders.
// The query functions below receive finished text and bind every value.

const AUDIT_INSERT = ["[CreatedByEmail]", "[CreatedByName]", "[ModifiedByEmail]", "[ModifiedByName]"];

function knownTable(def: TableDef): string {
  const hit = Object.values(TABLES).find((t) => t.table === def.table);
  if (!hit) throw new Error("Unknown table.");
  return `dbo.${q(hit.table)}`;
}

function knownColumns(def: TableDef, cols: string[]): string[] {
  return cols.map((c) => {
    if (!Object.prototype.hasOwnProperty.call(def.columns, c)) throw new Error("Unknown column.");
    return q(c);
  });
}

export const statementText = {
  selectPage: (def: TableDef, where: string) => `SELECT TOP (@size) * FROM ${knownTable(def)} WHERE ${where} ORDER BY [ID]`,
  selectById: (def: TableDef) => `SELECT * FROM ${knownTable(def)} WHERE [ID] = @id`,
  insert: (def: TableDef, cols: string[]) =>
    `INSERT INTO ${knownTable(def)} (${[...knownColumns(def, cols), ...AUDIT_INSERT].join(", ")}) OUTPUT INSERTED.* ` +
    `VALUES (${[...cols.map((_, i) => `@v${i}`), "@byEmail", "@byName", "@byEmail", "@byName"].join(", ")})`,
  update: (def: TableDef, cols: string[]) =>
    `UPDATE ${knownTable(def)} SET ${[
      ...knownColumns(def, cols).map((c, i) => `${c} = @v${i}`),
      "[Modified] = SYSUTCDATETIME()",
      "[ModifiedByEmail] = @byEmail",
      "[ModifiedByName] = @byName",
    ].join(", ")} OUTPUT INSERTED.* WHERE [ID] = @id`,
  deleteById: (def: TableDef) => `DELETE FROM ${knownTable(def)} WHERE [ID] = @id`,
  clear: (def: TableDef) => `DELETE FROM ${knownTable(def)}`,
};

export async function selectPage(def: TableDef, where: Where[], after: number, size: number) {
  const w = and([...where, { sql: "[ID] > @after", bind: (r) => r.input("after", sql.Int, after) }]);
  const r = await newRequest();
  w.bind(r);
  r.input("size", sql.Int, size + 1);
  const stmt = statementText.selectPage(def, w.sql);
  const res = await r.query(stmt);
  const rows = res.recordset as Record<string, unknown>[];
  return { rows: rows.slice(0, size), more: rows.length > size };
}

export async function selectById(def: TableDef, id: number) {
  const r = await newRequest();
  r.input("id", sql.Int, id);
  const stmt = statementText.selectById(def);
  const res = await r.query(stmt);
  return (res.recordset[0] as Record<string, unknown> | undefined) ?? null;
}

function bindValues(r: sql.Request, def: TableDef, values: Record<string, unknown>) {
  Object.entries(values).forEach(([c, v], i) => {
    const type = def.columns[c];
    const t = type === "number" ? sql.Float : type === "bool" ? sql.Bit : type === "longtext" ? sql.NVarChar(sql.MAX) : sql.NVarChar(TEXT_MAX);
    r.input(`v${i}`, t, v);
  });
}

export async function insertRow(def: TableDef, values: Record<string, unknown>, by: { email: string; name: string }) {
  const cols = Object.keys(values);
  const r = await newRequest();
  bindValues(r, def, values);
  r.input("byEmail", sql.NVarChar(TEXT_MAX), by.email);
  r.input("byName", sql.NVarChar(TEXT_MAX), by.name);
  const stmt = statementText.insert(def, cols);
  const res = await r.query(stmt);
  return res.recordset[0] as Record<string, unknown>;
}

export async function updateRow(def: TableDef, id: number, values: Record<string, unknown>, by: { email: string; name: string }) {
  const cols = Object.keys(values);
  const r = await newRequest();
  bindValues(r, def, values);
  r.input("id", sql.Int, id);
  r.input("byEmail", sql.NVarChar(TEXT_MAX), by.email);
  r.input("byName", sql.NVarChar(TEXT_MAX), by.name);
  const stmt = statementText.update(def, cols);
  const res = await r.query(stmt);
  return (res.recordset[0] as Record<string, unknown> | undefined) ?? null;
}

export async function deleteRow(def: TableDef, id: number): Promise<boolean> {
  const r = await newRequest();
  r.input("id", sql.Int, id);
  const stmt = statementText.deleteById(def);
  const res = await r.query(stmt);
  return (res.rowsAffected[0] ?? 0) > 0;
}

export async function clearTable(def: TableDef): Promise<void> {
  const stmt = statementText.clear(def);
  const r = await newRequest();
  await r.query(stmt);
}

/** Plant of the study `key` (Dimensionamentos.Chave), or null when there is no such study. */
export async function studyPlant(key: string): Promise<string | null> {
  const r = await newRequest();
  r.input("k", sql.NVarChar(TEXT_MAX), key);
  const res = await r.query("SELECT TOP (1) [Planta] FROM dbo.[Dimensionamentos] WHERE [Chave] = @k");
  const row = res.recordset[0] as { Planta?: string } | undefined;
  return row ? String(row.Planta ?? "") : null;
}

export async function accessRowFor(email: string) {
  const r = await newRequest();
  r.input("e", sql.NVarChar(TEXT_MAX), email);
  const res = await r.query("SELECT TOP (1) [Perfil], [Plantas] FROM dbo.[Acessos] WHERE LOWER(LTRIM(RTRIM([Title]))) = @e ORDER BY [ID]");
  return (res.recordset[0] as { Perfil?: string; Plantas?: string } | undefined) ?? null;
}

export async function touchUser(email: string, name: string): Promise<void> {
  const r = await newRequest();
  r.input("e", sql.NVarChar(TEXT_MAX), email);
  r.input("n", sql.NVarChar(TEXT_MAX), name);
  await r.query(
    "MERGE dbo.[Usuarios] AS t USING (SELECT @e AS Email, @n AS Nome) AS s ON t.[Email] = s.Email " +
      "WHEN MATCHED THEN UPDATE SET [Nome] = s.Nome, [UltimoAcesso] = SYSUTCDATETIME() " +
      "WHEN NOT MATCHED THEN INSERT ([Email], [Nome]) VALUES (s.Email, s.Nome);",
  );
}

/** People who signed in to the app (or have an access row), matching `term`. */
export async function searchUsers(term: string, top: number) {
  const r = await newRequest();
  r.input("t", sql.NVarChar(TEXT_MAX), `%${term.replace(/[\\%_[]/g, (c) => `\\${c}`)}%`);
  r.input("top", sql.Int, top);
  const res = await r.query(
    "SELECT TOP (@top) Email, Nome FROM (" +
      "SELECT [Email], [Nome] FROM dbo.[Usuarios] UNION SELECT LOWER(LTRIM(RTRIM([Title]))), [Nome] FROM dbo.[Acessos]) u " +
      "WHERE Email LIKE @t ESCAPE '\\' OR Nome LIKE @t ESCAPE '\\' ORDER BY Nome",
  );
  return res.recordset as { Email: string; Nome: string | null }[];
}
