// Carga em massa do Master data por Excel (só admin): modelo para baixar, leitura da planilha e plano do que será
// criado, completado ou ignorado. Funções puras (a tela e a gravação ficam em pages/cadastros-bulk.tsx).
// Nunca grava dados de demonstração e nunca apaga nem sobrescreve o que já está cadastrado.
import type { DictItem, DictKind } from "./dictionary";
import { isDemoName } from "./demo-name";
import { norm as idNorm, type PlantLink } from "./plant-flow-graph";
import { addLink, cellNode, machineNode } from "./plant-tree";
import type { XSheet } from "./xlsx-read";
import { textPart, writeZip } from "./zip-write";

export type BulkKind = Exclude<DictKind, "linha">;
export const BULK_MAX_ROWS = 2000;
export const NAME_MAX = 120;
const MAX_CHANGEOVER = 1440;

export interface BulkRow {
  /** número da linha na planilha (para avisos) */
  line: number;
  kind: BulkKind | null;
  name: string;
  /** célula da máquina (só para máquinas) */
  parent: string;
  /** fração (0,85 = 85%) */
  oee: number | null;
  changeoverMin: number | null;
  error?: string;
  /** nome da aba da planilha (para avisos) */
  sheet?: string;
}

export interface BulkPatch {
  parent?: string;
  oee?: number;
  changeoverMin?: number;
}
export interface BulkAction {
  row: BulkRow;
  action: "add" | "fill" | "same" | "error";
  why?: string;
  /** só em "fill": o que falta no cadastro e a planilha traz */
  patch?: BulkPatch;
  existing?: DictItem;
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const KIND_WORDS: Record<string, BulkKind> = {
  cell: "celula",
  celula: "celula",
  family: "modelo",
  familia: "modelo",
  model: "modelo",
  modelo: "modelo",
  machine: "maquina",
  maquina: "maquina",
};

/** Abas e títulos do modelo (uma coisa por aba; tudo que aponta para outra coisa é lista suspensa). */
export const BULK_HEADERS = {
  en: {
    help: "Instructions",
    cells: "1 Cells",
    families: "2 Families",
    machines: "3 Machines",
    cellFlow: "4 Cell flow",
    machineFlow: "5 Machine flow",
    cellHead: ["Cell"],
    familyHead: ["Family"],
    machineHead: ["Machine", "Cell", "OEE (%)", "Changeover (min)"],
    cellFlowHead: ["From cell", "To cell"],
    machineFlowHead: ["From machine", "To machine"],
  },
  pt: {
    help: "Instruções",
    cells: "1 Células",
    families: "2 Famílias",
    machines: "3 Máquinas",
    cellFlow: "4 Fluxo de células",
    machineFlow: "5 Fluxo de máquinas",
    cellHead: ["Célula"],
    familyHead: ["Família"],
    machineHead: ["Máquina", "Célula", "OEE (%)", "Troca (min)"],
    cellFlowHead: ["De célula", "Para célula"],
    machineFlowHead: ["De máquina", "Para máquina"],
  },
} as const;

// ---------- leitura ----------

type ColKey = "type" | "name" | "cell" | "oee" | "changeover";
function colOf(header: string): ColKey | null {
  const h = norm(header);
  if (h === "type" || h === "tipo") return "type";
  if (h === "name" || h === "nome") return "name";
  if (h.startsWith("cell") || h.startsWith("celula")) return "cell";
  if (h.startsWith("oee")) return "oee";
  if (h.startsWith("changeover") || h.startsWith("troca") || h.startsWith("setup")) return "changeover";
  return null;
}

const textOf = (sheet: XSheet, r: number, c: number): string => {
  const v = sheet.rows.get(r)?.get(c)?.value;
  return v === null || v === undefined ? "" : String(v).trim();
};
function numberOf(sheet: XSheet, r: number, c: number): { n: number | null; bad: boolean } {
  const v = sheet.rows.get(r)?.get(c)?.value;
  if (v === null || v === undefined || String(v).trim() === "") return { n: null, bad: false };
  if (typeof v === "number") return Number.isFinite(v) ? { n: v, bad: false } : { n: null, bad: true };
  const n = Number(String(v).trim().replace(/%/g, "").replace(/,/g, "."));
  return Number.isFinite(n) ? { n: String(v).includes("%") ? n / 100 : n, bad: false } : { n: null, bad: true };
}

/** OEE como fração: aceita 85, 85% ou 0,85. Fora de 1–100% é inválido. */
export function oeeFraction(n: number): number | null {
  if (n > 0 && n <= 1) return n;
  if (n > 1 && n <= 100) return n / 100;
  return null;
}

/** OEE e troca da máquina (já lidos da planilha) para dentro da linha; erro vai em row.error. */
function applyMachineNumbers(row: BulkRow, oee: { n: number | null; bad: boolean }, co: { n: number | null; bad: boolean }) {
  if (oee.bad) row.error = "OEE is not a number.";
  else if (oee.n !== null) {
    const f = oeeFraction(oee.n);
    if (f === null) row.error = "OEE must be between 1 and 100 (%).";
    else row.oee = f;
  }
  if (!row.error) {
    if (co.bad) row.error = "Changeover is not a number.";
    else if (co.n !== null) {
      if (co.n < 0 || co.n > MAX_CHANGEOVER) row.error = `Changeover must be between 0 and ${MAX_CHANGEOVER} minutes.`;
      else row.changeoverMin = co.n;
    }
  }
}

/** Procura a linha de títulos (nas 10 primeiras) e lê as linhas de dados abaixo dela. */
export function parseMasterSheet(sheet: XSheet): { rows: BulkRow[]; headerFound: boolean } {
  let head = 0;
  const cols = new Map<ColKey, number>();
  for (let r = 1; r <= Math.min(10, sheet.maxRow) && !head; r++) {
    const found = new Map<ColKey, number>();
    for (const [c, cell] of sheet.rows.get(r) ?? []) {
      const k = cell.value === null ? null : colOf(String(cell.value));
      if (k && !found.has(k)) found.set(k, c);
    }
    if (found.has("type") && found.has("name")) {
      head = r;
      for (const [k, c] of found) cols.set(k, c);
    }
  }
  if (!head) return { rows: [], headerFound: false };
  const rows: BulkRow[] = [];
  for (let r = head + 1; r <= sheet.maxRow; r++) {
    const typeText = textOf(sheet, r, cols.get("type")!);
    const name = textOf(sheet, r, cols.get("name")!);
    const parent = cols.has("cell") ? textOf(sheet, r, cols.get("cell")!) : "";
    const oee = cols.has("oee") ? numberOf(sheet, r, cols.get("oee")!) : { n: null, bad: false };
    const co = cols.has("changeover") ? numberOf(sheet, r, cols.get("changeover")!) : { n: null, bad: false };
    if (!typeText && !name && !parent && oee.n === null && co.n === null && !oee.bad && !co.bad) continue; // linha em branco
    const row: BulkRow = { line: r, kind: KIND_WORDS[norm(typeText)] ?? null, name, parent, oee: null, changeoverMin: null };
    if (!typeText || !row.kind) row.error = typeText ? `Type "${typeText}" is not Cell, Family or Machine.` : "Type is empty.";
    else if (!name) row.error = "Name is empty.";
    else if (row.kind === "maquina") applyMachineNumbers(row, oee, co);
    rows.push(row);
  }
  return { rows, headerFound: true };
}

// ---------- plano ----------

/** O que fazer com cada linha: criar o que não existe, completar campos vazios do que existe (célula, OEE, troca) e ignorar o resto. */
export function planBulk(rows: BulkRow[], existing: DictItem[]): BulkAction[] {
  const seen = new Set<string>();
  const inFileCells = new Set(rows.filter((r) => r.kind === "celula" && r.name && !r.error && !isDemoName(r.name)).map((r) => norm(r.name)));
  const out: BulkAction[] = [];
  for (const row of rows) {
    if (row.error || !row.kind) {
      out.push({ row, action: "error", why: row.error ?? "Invalid row." });
      continue;
    }
    const name = row.name.trim();
    if (isDemoName(name) || isDemoName(row.parent)) {
      out.push({ row, action: "error", why: "Demo names are never stored in Master data." });
      continue;
    }
    if (name.length > NAME_MAX) {
      out.push({ row, action: "error", why: `Name is longer than ${NAME_MAX} characters.` });
      continue;
    }
    const key = `${row.kind}|${norm(name)}`;
    if (seen.has(key)) {
      out.push({ row, action: "same", why: "Repeated in the file." });
      continue;
    }
    seen.add(key);
    if (row.kind === "maquina" && row.parent) {
      const known = existing.some((i) => i.kind === "celula" && sameName(i.name, row.parent)) || inFileCells.has(norm(row.parent));
      if (!known) {
        out.push({ row, action: "error", why: `Cell "${row.parent}" is not in Master data or in this file.` });
        continue;
      }
    }
    const have = existing.find((i) => i.kind === row.kind && sameName(i.name, name));
    if (!have) {
      out.push({ row, action: "add" });
      continue;
    }
    const patch: BulkPatch = {};
    if (row.kind === "maquina") {
      if (!have.parent && row.parent) patch.parent = row.parent;
      if (have.oee === null && row.oee !== null) patch.oee = row.oee;
      if (have.changeoverMin === null && row.changeoverMin !== null) patch.changeoverMin = row.changeoverMin;
    }
    out.push(Object.keys(patch).length ? { row, action: "fill", patch, existing: have } : { row, action: "same", why: "Already in Master data.", existing: have });
  }
  return out;
}

export const countBy = (plan: BulkAction[]) => ({
  add: plan.filter((p) => p.action === "add").length,
  fill: plan.filter((p) => p.action === "fill").length,
  same: plan.filter((p) => p.action === "same").length,
  error: plan.filter((p) => p.action === "error").length,
});

// ---------- aba Fluxo (ligações) ----------
// Regra: ligação de célula para célula OU de máquina para máquina. Nunca misturar.

export type FlowKind = "celula" | "maquina";
export interface FlowRow {
  line: number;
  kind: FlowKind | null;
  from: string;
  to: string;
  /** famílias que passam pela ligação (vazio = todas) */
  families: string[];
  error?: string;
  /** nome da aba da planilha (para avisos) */
  sheet?: string;
}
export interface FlowAction {
  row: FlowRow;
  action: "add" | "merge" | "same" | "error";
  why?: string;
}

const FLOW_KIND_WORDS: Record<string, FlowKind> = { cell: "celula", celula: "celula", machine: "maquina", maquina: "maquina" };
type FlowCol = "type" | "from" | "to" | "families";
function flowColOf(header: string): FlowCol | null {
  const h = norm(header);
  if (h === "type" || h === "tipo") return "type";
  if (h === "from" || h === "de" || h === "origem") return "from";
  if (h === "to" || h === "para" || h === "destino") return "to";
  if (h.startsWith("famil")) return "families";
  return null;
}

/** Lê a aba Fluxo: Tipo, De, Para e Famílias (separadas por ; ou ,). */
export function parseFlowSheet(sheet: XSheet): { rows: FlowRow[]; headerFound: boolean } {
  let head = 0;
  const cols = new Map<FlowCol, number>();
  for (let r = 1; r <= Math.min(10, sheet.maxRow) && !head; r++) {
    const found = new Map<FlowCol, number>();
    for (const [c, cell] of sheet.rows.get(r) ?? []) {
      const k = cell.value === null ? null : flowColOf(String(cell.value));
      if (k && !found.has(k)) found.set(k, c);
    }
    if (found.has("type") && found.has("from") && found.has("to")) {
      head = r;
      for (const [k, c] of found) cols.set(k, c);
    }
  }
  if (!head) return { rows: [], headerFound: false };
  const rows: FlowRow[] = [];
  for (let r = head + 1; r <= sheet.maxRow; r++) {
    const typeText = textOf(sheet, r, cols.get("type")!);
    const from = textOf(sheet, r, cols.get("from")!);
    const to = textOf(sheet, r, cols.get("to")!);
    const famText = cols.has("families") ? textOf(sheet, r, cols.get("families")!) : "";
    if (!typeText && !from && !to && !famText) continue;
    const families = [...new Map(famText.split(/[;,]/).map((f) => f.trim()).filter(Boolean).map((f) => [f.toLowerCase(), f] as const)).values()];
    const row: FlowRow = { line: r, kind: FLOW_KIND_WORDS[norm(typeText)] ?? null, from, to, families };
    if (!typeText || !row.kind) row.error = typeText ? `Type "${typeText}" is not Cell or Machine.` : "Type is empty.";
    else if (!from || !to) row.error = "From and To are both required.";
    else if (sameName(from, to)) row.error = "From and To are the same.";
    else if (from.length > NAME_MAX || to.length > NAME_MAX) row.error = `Name is longer than ${NAME_MAX} characters.`;
    rows.push(row);
  }
  return { rows, headerFound: true };
}

/**
 * Confere cada ligação (nomes no Master data ou na aba Master data do mesmo arquivo, mesmo tipo nas duas pontas,
 * famílias conhecidas) e monta a lista final de ligações: o que já existe é mantido e as famílias são somadas.
 */
export function planFlow(
  rows: FlowRow[],
  existing: DictItem[],
  masterPlan: BulkAction[],
  links: PlantLink[],
): { actions: FlowAction[]; next: PlantLink[] } {
  const known = (kind: BulkKind) => {
    const m = new Map<string, string>();
    for (const i of existing) if (i.kind === kind && i.active !== false) m.set(idNorm(i.name), i.name.trim());
    for (const a of masterPlan) if (a.action === "add" && a.row.kind === kind) m.set(idNorm(a.row.name), a.row.name.trim());
    return m;
  };
  const names: Record<FlowKind, Map<string, string>> = { celula: known("celula"), maquina: known("maquina") };
  const fams = known("modelo");
  const label = { celula: "Cell", maquina: "Machine" } as const;
  const actions: FlowAction[] = [];
  let next = links;
  for (const row of rows) {
    const bad = (why: string) => actions.push({ row, action: "error", why });
    if (row.error || !row.kind) {
      bad(row.error ?? "Invalid row.");
      continue;
    }
    if (isDemoName(row.from) || isDemoName(row.to) || row.families.some(isDemoName)) {
      bad("Demo names are never stored in Master data.");
      continue;
    }
    const miss = [row.from, row.to].find((n) => !names[row.kind!].has(idNorm(n)));
    if (miss) {
      bad(`${label[row.kind]} "${miss}" is not in Master data or in this file.`);
      continue;
    }
    const badFam = row.families.find((f) => !fams.has(idNorm(f)));
    if (badFam) {
      bad(`Family "${badFam}" is not in Master data or in this file.`);
      continue;
    }
    const node = row.kind === "celula" ? cellNode : machineNode;
    const from = node(idNorm(row.from));
    const to = node(idNorm(row.to));
    const famNames = row.families.map((f) => fams.get(idNorm(f))!);
    const before = next.find((l) => l.from === from && l.to === to);
    if (before && !famNames.length) {
      // par já ligado e a linha não traz família: não mexe (nunca amplia para "todas" uma ligação que o app restringiu a certas famílias)
      actions.push({ row, action: "same", why: "Already in the flow." });
      continue;
    }
    const after = addLink(next, from, to, famNames);
    const now = after.find((l) => l.from === from && l.to === to)!;
    const changed = !before || JSON.stringify(before.families ?? null) !== JSON.stringify(now.families ?? null);
    next = after;
    actions.push(!before ? { row, action: "add" } : changed ? { row, action: "merge" } : { row, action: "same", why: "Already in the flow." });
  }
  return { actions, next };
}

export const countFlow = (plan: FlowAction[]) => ({
  add: plan.filter((p) => p.action === "add").length,
  merge: plan.filter((p) => p.action === "merge").length,
  same: plan.filter((p) => p.action === "same").length,
  error: plan.filter((p) => p.action === "error").length,
});

// ---------- leitura das abas do modelo (uma coisa por aba) ----------

type HKey = "type" | "name" | "cell" | "machine" | "family" | "oee" | "changeover" | "from" | "to" | "fromCell" | "toCell" | "fromMachine" | "toMachine";
const HEAD_WORDS = new Map<string, HKey>(
  Object.entries({
    type: "type",
    tipo: "type",
    name: "name",
    nome: "name",
    cell: "cell",
    celula: "cell",
    machine: "machine",
    maquina: "machine",
    family: "family",
    familia: "family",
    families: "family",
    familias: "family",
    oee: "oee",
    changeover: "changeover",
    troca: "changeover",
    setup: "changeover",
    from: "from",
    de: "from",
    origem: "from",
    to: "to",
    para: "to",
    destino: "to",
    "from cell": "fromCell",
    "de celula": "fromCell",
    "to cell": "toCell",
    "para celula": "toCell",
    "from machine": "fromMachine",
    "de maquina": "fromMachine",
    "to machine": "toMachine",
    "para maquina": "toMachine",
  } as Record<string, HKey>),
);
/** Título da coluna sem acento, sem maiúsculas e sem o que vem entre parênteses ("Família (opcional)" vale "familia"). */
const headKey = (s: string): HKey | null => HEAD_WORDS.get(norm(s).replace(/\s*\(.*\)\s*$/, "")) ?? null;

type SheetKind = "cells" | "families" | "machines" | "cellFlow" | "machineFlow" | "legacyMaster" | "legacyFlow";
function sheetKindOf(found: Map<HKey, number>): SheetKind | null {
  if (found.has("fromMachine") && found.has("toMachine")) return "machineFlow";
  if (found.has("fromCell") && found.has("toCell")) return "cellFlow";
  if (found.has("type") && found.has("from") && found.has("to")) return "legacyFlow";
  if (found.has("type") && found.has("name")) return "legacyMaster";
  if (found.has("machine")) return "machines";
  if (found.size === 1 && found.has("family")) return "families";
  if (found.size === 1 && found.has("cell")) return "cells";
  return null;
}
function findSheet(sheet: XSheet): { kind: SheetKind; head: number; cols: Map<HKey, number> } | null {
  for (let r = 1; r <= Math.min(10, sheet.maxRow); r++) {
    const found = new Map<HKey, number>();
    for (const [c, cell] of sheet.rows.get(r) ?? []) {
      const k = cell.value === null ? null : headKey(String(cell.value));
      if (k && !found.has(k)) found.set(k, c);
    }
    const kind = sheetKindOf(found);
    if (kind) return { kind, head: r, cols: found };
  }
  return null;
}

const splitFamilies = (s: string) => [...new Map(s.split(/[;,]/).map((f) => f.trim()).filter(Boolean).map((f) => [f.toLowerCase(), f] as const)).values()];

export interface ParsedBulk {
  /** itens do Master data (abas Células, Famílias, Máquinas ou o formato antigo); null = nenhuma dessas abas */
  master: BulkRow[] | null;
  /** ligações (abas de fluxo ou o formato antigo); null = nenhuma dessas abas */
  flow: FlowRow[] | null;
  /** alguma aba passou do limite de linhas */
  tooBig: boolean;
}

/** Lê todas as abas de uma planilha, reconhecendo cada uma pelos títulos (não pelo nome da aba). */
export function parseBulkSheets(sheets: XSheet[]): ParsedBulk {
  const out: ParsedBulk = { master: null, flow: null, tooBig: false };
  const addMaster = (rows: BulkRow[]) => {
    out.master = [...(out.master ?? []), ...rows];
    if (rows.length > BULK_MAX_ROWS) out.tooBig = true;
  };
  const addFlow = (rows: FlowRow[]) => {
    out.flow = [...(out.flow ?? []), ...rows];
    if (rows.length > BULK_MAX_ROWS) out.tooBig = true;
  };
  for (const sheet of sheets) {
    const hit = findSheet(sheet);
    if (!hit) continue;
    const { kind, head, cols } = hit;
    if (kind === "legacyMaster") {
      addMaster(parseMasterSheet(sheet).rows.map((r) => ({ ...r, sheet: sheet.name })));
    } else if (kind === "legacyFlow") {
      addFlow(parseFlowSheet(sheet).rows.map((r) => ({ ...r, sheet: sheet.name })));
    } else if (kind === "cells" || kind === "families") {
      const col = cols.get(kind === "cells" ? "cell" : "family")!;
      const rows: BulkRow[] = [];
      for (let r = head + 1; r <= sheet.maxRow; r++) {
        const name = textOf(sheet, r, col);
        if (name) rows.push({ line: r, kind: kind === "cells" ? "celula" : "modelo", name, parent: "", oee: null, changeoverMin: null, sheet: sheet.name });
      }
      addMaster(rows);
    } else if (kind === "machines") {
      const rows: BulkRow[] = [];
      for (let r = head + 1; r <= sheet.maxRow; r++) {
        const name = textOf(sheet, r, cols.get("machine")!);
        const parent = cols.has("cell") ? textOf(sheet, r, cols.get("cell")!) : "";
        const oee = cols.has("oee") ? numberOf(sheet, r, cols.get("oee")!) : { n: null, bad: false };
        const co = cols.has("changeover") ? numberOf(sheet, r, cols.get("changeover")!) : { n: null, bad: false };
        if (!name && !parent && oee.n === null && co.n === null && !oee.bad && !co.bad) continue;
        const row: BulkRow = { line: r, kind: "maquina", name, parent, oee: null, changeoverMin: null, sheet: sheet.name };
        if (!name) row.error = "Name is empty.";
        else applyMachineNumbers(row, oee, co);
        rows.push(row);
      }
      addMaster(rows);
    } else {
      const flowKind: FlowKind = kind === "cellFlow" ? "celula" : "maquina";
      const [fromKey, toKey] = flowKind === "celula" ? (["fromCell", "toCell"] as const) : (["fromMachine", "toMachine"] as const);
      const rows: FlowRow[] = [];
      for (let r = head + 1; r <= sheet.maxRow; r++) {
        const from = textOf(sheet, r, cols.get(fromKey)!);
        const to = textOf(sheet, r, cols.get(toKey)!);
        const famText = cols.has("family") ? textOf(sheet, r, cols.get("family")!) : "";
        if (!from && !to && !famText) continue;
        const row: FlowRow = { line: r, kind: flowKind, from, to, families: splitFamilies(famText), sheet: sheet.name };
        if (!from || !to) row.error = "From and To are both required.";
        else if (sameName(from, to)) row.error = "From and To are the same.";
        else if (from.length > NAME_MAX || to.length > NAME_MAX) row.error = `Name is longer than ${NAME_MAX} characters.`;
        rows.push(row);
      }
      addFlow(rows);
    }
  }
  return out;
}

// ---------- modelo para baixar ----------

/** O que a planta já tem, para o modelo vir preenchido (o administrador só acrescenta linhas). */
export interface TemplateData {
  cells: string[];
  families: string[];
  machines: { name: string; cell: string; oee: number | null; changeoverMin: number | null }[];
  cellLinks: { from: string; to: string }[];
  machineLinks: { from: string; to: string }[];
}
const EMPTY_TEMPLATE: TemplateData = { cells: [], families: [], machines: [], cellLinks: [], machineLinks: [] };

/** Cadastros ativos e ligações da planta no formato das abas (uma linha por ligação; as famílias de cada ligação ficam no app). */
export function templateDataFrom(items: DictItem[], links: PlantLink[]): TemplateData {
  const byName = (a: DictItem, b: DictItem) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const act = (k: BulkKind) => items.filter((i) => i.kind === k && i.active !== false && i.name.trim()).sort(byName);
  const cells = act("celula");
  const families = act("modelo");
  const machines = act("maquina");
  const names = (list: DictItem[]) => new Map(list.map((i) => [idNorm(i.name), i.name.trim()] as const));
  const cellName = names(cells);
  const machName = names(machines);
  const rowsOf = (prefix: "C:" | "M:", nm: Map<string, string>) => {
    const out: { from: string; to: string }[] = [];
    const seen = new Set<string>();
    for (const l of links) {
      if (!l.from.startsWith(prefix) || !l.to.startsWith(prefix) || seen.has(`${l.from}>${l.to}`)) continue;
      const from = nm.get(l.from.slice(2));
      const to = nm.get(l.to.slice(2));
      if (!from || !to) continue;
      seen.add(`${l.from}>${l.to}`);
      out.push({ from, to });
    }
    return out;
  };  return {
    cells: cells.map((c) => c.name.trim()),
    families: families.map((f) => f.name.trim()),
    machines: machines.map((m) => ({ name: m.name.trim(), cell: m.parent.trim(), oee: m.oee === null ? null : Math.round(m.oee * 1000) / 10, changeoverMin: m.changeoverMin })),
    cellLinks: rowsOf("C:", cellName),
    machineLinks: rowsOf("M:", machName),
  };
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i: number) => String.fromCharCode(65 + i);
const cellXml = (ref: string, text: string, style = 0) => `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${xmlEsc(text)}</t></is></c>`;
const numXml = (ref: string, n: number) => `<c r="${ref}"><v>${n}</v></c>`;

interface Validation {
  sqref: string;
  /** "list": intervalo de nomes; "decimal": entre f1 e f2 */
  kind: "list" | "decimal";
  f1: string;
  f2?: string;
  title: string;
  msg: string;
}
const valXml = (v: Validation) =>
  `<dataValidation type="${v.kind}"${v.kind === "decimal" ? ' operator="between"' : ""} allowBlank="1" showErrorMessage="1" errorTitle="${xmlEsc(v.title)}" error="${xmlEsc(v.msg)}" sqref="${v.sqref}"><formula1>${xmlEsc(v.f1)}</formula1>${v.f2 ? `<formula2>${xmlEsc(v.f2)}</formula2>` : ""}</dataValidation>`;

function sheetXml(heads: readonly string[], rows: (string | number | null)[][], widths: number[], vals: Validation[]): string {
  const data = rows
    .map(
      (r, i) =>
        `<row r="${i + 2}">${r
          .map((v, j) => (v === null || v === "" ? "" : typeof v === "number" ? numXml(`${colName(j)}${i + 2}`, v) : cellXml(`${colName(j)}${i + 2}`, v)))
          .join("")}</row>`,
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData><row r="1">${heads.map((t, i) => cellXml(`${colName(i)}1`, t, 1)).join("")}</row>${data}</sheetData>` +
    (vals.length ? `<dataValidations count="${vals.length}">${vals.map(valXml).join("")}</dataValidations>` : "") +
    `</worksheet>`
  );
}

const HELP_LINES: Record<"en" | "pt", string[]> = {
  pt: [
    "Carga em massa do Master data (somente administradores)",
    "",
    "Preencha as abas na ordem, da 1 à 5. Pode deixar abas em branco.",
    "1 Células: uma célula por linha.",
    "2 Famílias: uma família por linha.",
    "3 Máquinas: uma máquina por linha. Escolha a Célula na lista (ela mostra as células da aba 1 e as que já estão no Master data). OEE (%) de 1 a 100 e Troca em minutos são opcionais.",
    "4 Fluxo de células: cada linha liga uma célula a outra (De → Para), escolhidas nas listas.",
    "5 Fluxo de máquinas: igual, mas de máquina para máquina.",
    "As famílias NÃO são ligadas aqui. Depois do envio, no app (Master data > Flowchart) você escolhe por quais famílias cada ligação vale. Até lá, a ligação vale para todas.",
    "Célula só liga a célula e máquina só liga a máquina; por isso há uma aba para cada.",
    "",
    "Regras",
    "O que já existe não é apagado nem sobrescrito. Se uma máquina já cadastrada está sem célula, OEE ou troca, a planilha completa esses campos vazios.",
    "Ligação que já existe continua como está: as famílias definidas no app não mudam.",
    "Nomes que começam com DEMO nunca entram no Master data.",
    "A carga vale para a planta que está ativa no app no momento do envio. Até 2.000 linhas por aba.",
    "Dica: no app, use 'Baixar com os dados atuais'. O modelo já vem com o que a planta tem e você só acrescenta linhas.",
    "",
    "EXEMPLO (não é enviado; copie o formato para as abas)",
    "1 Células: Jaqueta | Rake 281",
    "2 Famílias: F1H | F2K     (só os nomes; quais famílias passam por cada ligação é definido no app)",
    "3 Máquinas: SD217 | Jaqueta | 90 | 12     e     Prensa | Rake 281 | 80 | 5",
    "4 Fluxo de células: Jaqueta | Rake 281",
    "5 Fluxo de máquinas: SD217 | Prensa",
  ],
  en: [
    "Master data bulk upload (administrators only)",
    "",
    "Fill in the sheets in order, 1 to 5. You can leave sheets empty.",
    "1 Cells: one cell per row.",
    "2 Families: one family per row.",
    "3 Machines: one machine per row. Pick the Cell from the list (it shows the cells of sheet 1 and the ones already in Master data). OEE (%) from 1 to 100 and Changeover in minutes are optional.",
    "4 Cell flow: each row connects one cell to another (From → To), picked from the lists.",
    "5 Machine flow: the same, but from machine to machine.",
    "Families are NOT connected here. After the upload, in the app (Master data > Flowchart) you choose which families each connection applies to. Until then, the connection applies to all of them.",
    "A cell only connects to a cell and a machine only to a machine; that is why there is one sheet for each.",
    "",
    "Rules",
    "Existing items are never deleted or overwritten. If a registered machine has no cell, OEE or changeover, the file fills in those empty fields.",
    "Existing connections stay as they are: the families set in the app do not change.",
    "Names starting with DEMO never enter Master data.",
    "The upload goes to the plant that is active in the app when you send it. Up to 2,000 rows per sheet.",
    "Tip: in the app, use 'Download with current data'. The template already comes with what the plant has and you only add rows.",
    "",
    "EXAMPLE (not uploaded; copy the format to the sheets)",
    "1 Cells: Jaqueta | Rake 281",
    "2 Families: F1H | F2K     (names only; which families go through each connection is set in the app)",
    "3 Machines: SD217 | Jaqueta | 90 | 12     and     Prensa | Rake 281 | 80 | 5",
    "4 Cell flow: Jaqueta | Rake 281",
    "5 Machine flow: SD217 | Prensa",
  ],
};

const MSG = {
  en: {
    title: "Not allowed",
    cell: "Pick a cell from the list. Add new cells in sheet 1 first.",
    machine: "Pick a machine from the list. Add new machines in sheet 3 first.",
    oee: "OEE must be between 1 and 100.",
    changeover: "Changeover must be between 0 and 1440 minutes.",
  },
  pt: {
    title: "Não permitido",
    cell: "Escolha uma célula da lista. Cadastre as células novas na aba 1 antes.",
    machine: "Escolha uma máquina da lista. Cadastre as máquinas novas na aba 3 antes.",
    oee: "O OEE deve estar entre 1 e 100.",
    changeover: "A troca deve estar entre 0 e 1440 minutos.",
  },
} as const;

/**
 * Modelo para baixar: instruções + 5 abas (Células, Famílias, Máquinas, Fluxo de células, Fluxo de máquinas).
 * Tudo que aponta para outra coisa é lista suspensa alimentada pelas outras abas. Sem `data` vem só com os títulos
 * (sem linhas de exemplo, para ninguém enviar exemplo sem querer); com `data` vem com o que a planta já tem.
 */
export async function buildTemplate(lang: "en" | "pt", data?: TemplateData): Promise<Uint8Array> {
  const h = BULK_HEADERS[lang];
  const m = MSG[lang];
  const d = data ?? EMPTY_TEMPLATE;
  const last = BULK_MAX_ROWS + 1;
  const col = (name: string) => `'${name}'!$A$2:$A$${last}`;
  const cellsRange = col(h.cells);
  const machRange = col(h.machines);
  const list = (sqref: string, f1: string, msg: string): Validation => ({ sqref, kind: "list", f1, title: m.title, msg });
  const sheets: { name: string; xml: string }[] = [
    {
      name: h.help,
      xml:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="140" customWidth="1"/></cols><sheetData>` +
        HELP_LINES[lang].map((t, i) => (t ? `<row r="${i + 1}">${cellXml(`A${i + 1}`, t, i === 0 || t === "Regras" || t === "Rules" || t.startsWith("EXEMPLO") || t.startsWith("EXAMPLE") ? 1 : 0)}</row>` : "")).join("") +
        `</sheetData></worksheet>`,
    },
    { name: h.cells, xml: sheetXml(h.cellHead, d.cells.map((n) => [n]), [34], []) },
    { name: h.families, xml: sheetXml(h.familyHead, d.families.map((n) => [n]), [34], []) },
    {
      name: h.machines,
      xml: sheetXml(
        h.machineHead,
        d.machines.map((x) => [x.name, x.cell, x.oee, x.changeoverMin]),
        [34, 30, 14, 20],
        [
          list(`B2:B${last}`, cellsRange, m.cell),
          { sqref: `C2:C${last}`, kind: "decimal", f1: "1", f2: "100", title: m.title, msg: m.oee },
          { sqref: `D2:D${last}`, kind: "decimal", f1: "0", f2: "1440", title: m.title, msg: m.changeover },
        ],
      ),
    },
    {
      name: h.cellFlow,
      xml: sheetXml(h.cellFlowHead, d.cellLinks.map((x) => [x.from, x.to]), [30, 30], [list(`A2:B${last}`, cellsRange, m.cell)]),
    },
    {
      name: h.machineFlow,
      xml: sheetXml(h.machineFlowHead, d.machineLinks.map((x) => [x.from, x.to]), [30, 30], [list(`A2:B${last}`, machRange, m.machine)]),
    },
  ];
  const WS = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const parts = await Promise.all([
    textPart(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${WS}"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ),
    textPart("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    textPart(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    ),
    textPart(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ),
    textPart(
      "xl/styles.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    ),
    ...sheets.map((s, i) => textPart(`xl/worksheets/sheet${i + 1}.xml`, s.xml)),
  ]);
  return writeZip(parts);
}
/** Itens para a tabela Cadastros (endpoint de carga do administrador), na ordem célula, família, máquina. */
export function toImportRows(plant: string, adds: BulkAction[], by: string) {
  const order: Record<BulkKind, number> = { celula: 0, modelo: 1, maquina: 2 };
  return adds
    .filter((a) => a.action === "add" && a.row.kind)
    .sort((a, b) => order[a.row.kind!] - order[b.row.kind!])
    .map((a) => ({
      Title: a.row.name.trim(),
      Planta: plant,
      Tipo: { Value: a.row.kind },
      Pai: a.row.kind === "maquina" ? a.row.parent.trim() : "",
      Ativo: true,
      ...(a.row.kind === "maquina" && a.row.oee !== null ? { OEE: a.row.oee } : {}),
      ...(a.row.kind === "maquina" && a.row.changeoverMin !== null ? { ChangeoverMin: a.row.changeoverMin } : {}),
      CriadoPorNome: by,
    }));
}
