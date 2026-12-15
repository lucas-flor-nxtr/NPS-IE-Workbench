// Imports CSVs exported from the old SharePoint lists into the app's Azure SQL
// database, from your own machine (no browser upload).
//
//   npm run import:csv -- [--replace] [--sql saida.sql] [--map Tabela.Coluna=Cabeçalho] arquivo.csv...
//
// The table is picked from the file name (e.g. "Acessos-048bfb.csv" → Acessos).
// Without --sql it connects with SQL_USER / SQL_PASSWORD (and optional
// SQL_SERVER / SQL_DATABASE) and inserts the rows. With --sql it only writes a
// script to run in SSMS / Azure Data Studio / the portal's Query editor.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { autoMatch, buildRows, parseCsv } from "../src/lib/csv-import";
import { TABLES, type TableDef } from "../src/lib/data-schema";
import { toColumnValues } from "../server/rows";

const IMPORTED_BY = { email: "importacao@sharepoint", name: "Importação SharePoint" };

interface Args {
  replace: boolean;
  sqlOut: string | null;
  maps: Record<string, string>; // "Tabela.Coluna" → CSV header
  files: string[];
}

function parseArgs(argv: string[]): Args {
  const a: Args = { replace: false, sqlOut: null, maps: {}, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--replace") a.replace = true;
    else if (v === "--sql") a.sqlOut = argv[++i] ?? null;
    else if (v === "--map") {
      const [k, h] = (argv[++i] ?? "").split("=");
      if (!k || h === undefined) throw new Error("--map espera Tabela.Coluna=Cabeçalho");
      a.maps[k.toLowerCase()] = h;
    } else a.files.push(v);
  }
  if (!a.files.length) throw new Error("Informe ao menos um arquivo .csv");
  return a;
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/gi, "").toLowerCase();

function tableForFile(file: string): [string, TableDef] {
  const base = norm(path.basename(file, path.extname(file)).replace(/[-_ ]?048bfb.*$/i, ""));
  const hit = Object.entries(TABLES).find(([, d]) => norm(d.table) === base);
  if (!hit) throw new Error(`${path.basename(file)}: não sei a tabela. Nomeie como ${Object.values(TABLES).map((d) => d.table).join(", ")}.`);
  return hit;
}

/** UTF-8 (with or without BOM), UTF-16 (Excel "Unicode text") or Windows-1252 (Excel "CSV"). */
function decodeFile(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function load(file: string, def: TableDef, maps: Record<string, string>) {
  const csv = parseCsv(decodeFile(readFileSync(file)));
  const columns = Object.keys(def.columns);
  const mapping = autoMatch(columns, csv.headers);
  for (const c of columns) {
    const h = maps[`${def.table}.${c}`.toLowerCase()];
    if (h !== undefined) {
      mapping[c] = csv.headers.indexOf(h);
      if (mapping[c] < 0) throw new Error(`${def.table}: cabeçalho "${h}" não existe no CSV.`);
    }
  }
  const missing = columns.filter((c) => mapping[c] < 0);
  console.log(`\n${def.table} ← ${path.basename(file)}: ${csv.rows.length} linhas`);
  for (const c of columns) if (mapping[c] >= 0) console.log(`  ${c} ← "${csv.headers[mapping[c]]}"`);
  if (missing.length) console.log(`  sem correspondência (ficam vazias): ${missing.join(", ")}`);
  if (missing.length === columns.length) console.log(`  cabeçalhos encontrados no CSV: ${csv.headers.map((h) => JSON.stringify(h)).join(", ") || "(nenhum)"}`);
  const rows = buildRows(csv, def.columns, mapping).map((r, i) => {
    try {
      return toColumnValues(def, r);
    } catch (e) {
      throw new Error(`${def.table}, linha ${i + 2} do CSV: ${(e as Error).message}`);
    }
  });
  return rows.filter((r) => Object.values(r).some((v) => v !== null));
}

const lit = (v: unknown) =>
  v === null || v === undefined ? "NULL" : typeof v === "boolean" ? (v ? "1" : "0") : typeof v === "number" ? String(v) : `N'${String(v).replace(/'/g, "''")}'`;

function sqlScript(jobs: { def: TableDef; rows: Record<string, unknown>[] }[], replace: boolean): string {
  const out = ["SET XACT_ABORT ON;", "BEGIN TRANSACTION;"];
  for (const { def, rows } of jobs) {
    if (replace) out.push(`DELETE FROM dbo.[${def.table}];`);
    for (const r of rows) {
      const cols = Object.keys(r);
      const names = [...cols.map((c) => `[${c}]`), "[CreatedByEmail]", "[CreatedByName]", "[ModifiedByEmail]", "[ModifiedByName]"];
      const by = [lit(IMPORTED_BY.email), lit(IMPORTED_BY.name)];
      out.push(`INSERT INTO dbo.[${def.table}] (${names.join(", ")}) VALUES (${[...cols.map((c) => lit(r[c])), ...by, ...by].join(", ")});`);
    }
  }
  out.push("COMMIT;");
  return out.join("\n") + "\n";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const order = Object.keys(TABLES);
  const jobs = args.files
    .map((f) => ({ file: f, entry: tableForFile(f) }))
    .sort((a, b) => order.indexOf(a.entry[0]) - order.indexOf(b.entry[0]))
    .map(({ file, entry }) => ({ def: entry[1], rows: load(file, entry[1], args.maps) }));

  if (args.sqlOut) {
    writeFileSync(args.sqlOut, sqlScript(jobs, args.replace), "utf8");
    console.log(`\nScript gravado em ${args.sqlOut} (${jobs.reduce((n, j) => n + j.rows.length, 0)} linhas). Rode no banco nps-ie-workbench.`);
    return;
  }

  const db = await import("../server/db");
  const { missingConfig } = await import("../server/config");
  const missing = missingConfig();
  if (missing.length) throw new Error(`Defina as variáveis: ${missing.join(", ")}`);
  await db.ensureSchema();
  for (const { def, rows } of jobs) {
    if (args.replace) await db.clearTable(def);
    for (const r of rows) await db.insertRow(def, r, IMPORTED_BY);
    console.log(`${def.table}: ${rows.length} linhas gravadas${args.replace ? " (substituídas)" : ""}.`);
  }
  (await db.pool()).close();
}

main().catch((e) => {
  console.error(`\nErro: ${(e as Error).message}`);
  process.exit(1);
});
