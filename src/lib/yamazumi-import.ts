// Importação de elementos de trabalho a partir de um CSV (por exemplo, o resultado de uma análise de vídeo).
// Função pura: lê o texto e devolve os elementos e operadores novos; quem chama decide o que gravar.
import { uid, type ActivityType, type Operator, type ValueCategory, type WorkElement, type YamazumiData } from "./yamazumi-domain";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s*\(s\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

/** CSV simples com aspas; o separador é ";" ou "," conforme a primeira linha. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const ALIAS = {
  operator: ["operator", "operador", "op"],
  name: ["element", "elemento", "work element", "elemento de trabalho", "name", "nome"],
  type: ["type", "tipo", "activity", "atividade"],
  category: ["category", "categoria"],
  machine: ["machine / station", "machine/station", "machine", "station", "maquina / estacao", "maquina/estacao", "maquina", "estacao"],
  time: ["time", "tempo", "seconds", "segundos"],
};
const TYPE: Record<string, ActivityType> = {
  manual: "MANUAL",
  machine: "MACHINE",
  maquina: "MACHINE",
  auto: "MACHINE",
  walk: "WALK",
  caminhada: "WALK",
  andar: "WALK",
  wait: "WAIT",
  espera: "WAIT",
  aguardar: "WAIT",
};
const CATS: Record<string, ValueCategory> = { va: "VA", nnva: "NNVA", nva: "NVA" };

export type ImportError = "EMPTY" | "NO_NAME_COLUMN" | "NO_TIME_COLUMN" | "NO_MODEL" | "NO_ROWS";
export interface ImportResult {
  error: ImportError | null;
  operators: Operator[];
  elements: WorkElement[];
}

export function importElements(text: string, d: YamazumiData): ImportResult {
  const fail = (error: ImportError): ImportResult => ({ error, operators: [], elements: [] });
  const rows = parseCsv(text);
  if (rows.length < 2) return fail("EMPTY");
  const head = rows[0].map(norm);
  const find = (names: string[]) => head.findIndex((h) => names.includes(h));
  const cOp = find(ALIAS.operator);
  const cName = find(ALIAS.name);
  const cType = find(ALIAS.type);
  const cCat = find(ALIAS.category);
  const cMach = find(ALIAS.machine);
  if (cName < 0) return fail("NO_NAME_COLUMN");
  // colunas de tempo: uma por modelo do cenário (pelo nome) ou uma coluna genérica "Time" para o primeiro modelo
  const modelCols: { col: number; model: string }[] = [];
  for (const m of d.models) {
    const col = m.model ? head.indexOf(norm(m.model)) : -1;
    if (col >= 0) modelCols.push({ col, model: m.model });
  }
  if (!modelCols.length) {
    const cTime = find(ALIAS.time);
    if (cTime < 0) return fail("NO_TIME_COLUMN");
    const first = d.models.find((m) => m.model.trim());
    if (!first) return fail("NO_MODEL");
    modelCols.push({ col: cTime, model: first.model });
  }
  const ops = new Map(d.operators.map((o) => [norm(o.label), o]));
  const newOps: Operator[] = [];
  const elements: WorkElement[] = [];
  for (const r of rows.slice(1)) {
    const name = (r[cName] ?? "").trim();
    if (!name) continue;
    const label = cOp >= 0 ? (r[cOp] ?? "").trim() : "";
    let op = label ? ops.get(norm(label)) : d.operators[0];
    if (!op) {
      op = { id: uid(), label };
      ops.set(norm(label), op);
      newOps.push(op);
    }
    const times: Record<string, number> = {};
    for (const { col, model } of modelCols) {
      const raw = (r[col] ?? "").trim();
      const v = Number(raw.replace(",", "."));
      if (raw && Number.isFinite(v) && v >= 0) times[model] = v;
    }
    const machine = cMach >= 0 ? (r[cMach] ?? "").trim() : "";
    elements.push({
      id: uid(),
      operatorId: op.id,
      name,
      valueCategory: (cCat >= 0 && CATS[norm(r[cCat] ?? "")]) || "VA",
      activityType: (cType >= 0 && TYPE[norm(r[cType] ?? "")]) || "MANUAL",
      ...(machine ? { machine } : {}),
      times,
    });
  }
  if (!elements.length) return fail("NO_ROWS");
  return { error: null, operators: newOps, elements };
}

export const IMPORT_ERROR_TEXT: Record<ImportError, string> = {
  EMPTY: "The file is empty or has only the header row.",
  NO_NAME_COLUMN: "The file needs an Element column.",
  NO_TIME_COLUMN: "The file needs a Time column, or one column per family name.",
  NO_MODEL: "Add a family to the scenario first, so the times have somewhere to go.",
  NO_ROWS: "No rows with an element name were found.",
};

/** Modelo de CSV para o usuário (ou para o resultado de uma análise de vídeo). */
export const CSV_TEMPLATE = "Operator;Element;Type;Category;Machine / Station;Time\nOp 1;Pick housing;Manual;NNVA;Bench A;4\nOp 1;Fit bearing;Manual;VA;Bench A;18\nOp 1;Press bearing;Machine;VA;Press 1;12\nOp 1;Walk to bench B;Walk;NVA;;3\n";
