// Importação do WCT a partir da tabela da Nexteer (SWC, "Standardized Work Chart", modelo 07-1-5-F53).
// Lê as leituras de tempo e o tipo de cada elemento e recalcula tudo no app: os totais prontos do Excel não são usados,
// porque linhas sem fórmula (colunas U a X) fazem o Excel somar menos do que as leituras.
import { cellNumber, cellText, readWorkbook, type XSheet, type XWorkbook } from "./xlsx-read";
import { uid, type ActivityType, type Operator, type ValueCategory, type WorkElement, type YamazumiData } from "./yamazumi-domain";

export type WctImportError = "NO_SWC" | "NO_ROWS" | "TOO_MANY_OPERATORS" | "NO_MODEL";
export interface WctRow {
  /** número da linha na planilha (para avisos) */
  row: number;
  /** 0 = primeiro operador */
  operator: number;
  name: string;
  type: ActivityType;
  /** número da estação (coluna Machine No.), "" quando vazio */
  station: string;
  /** média das leituras; 0 quando não há leitura */
  seconds: number;
  readings: number;
}
export interface WctParsed {
  sheetName: string;
  processName: string;
  project: string;
  /** takt / Design CT digitado na planilha (as fórmulas, que repetem o maior ciclo, são ignoradas) */
  targetCt: number | null;
  /** peças por ciclo (Number of Pcs/Cycle); os tempos são por ciclo, não por peça */
  piecesPerCycle: number | null;
  /** "Max Operator CT" que o Excel mostrava ao salvar (valor guardado da fórmula); null se não houver */
  excelMaxCt: number | null;
  /** texto do título de cada operador (linha sem tipo e sem tempo no começo do bloco), "" quando não há */
  titles: string[];
  rows: WctRow[];
  operatorCount: number;
  issues: {
    /** linhas com tempo mas sem tipo (tratadas como Manual) */
    noType: number[];
    /** linhas com tipo mas sem nenhuma leitura de tempo */
    noTime: number[];
    /** linhas que o Excel não soma (células de total vazias), mas que têm leituras */
    excelSkipped: number[];
  };
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const TYPE: Record<string, ActivityType> = {
  manual: "MANUAL",
  machine: "MACHINE",
  maquina: "MACHINE",
  walk: "WALK",
  caminhada: "WALK",
  camina: "WALK",
  wait: "WAIT",
  espera: "WAIT",
};

/** Localiza a linha de títulos da tabela (Machine No. / Work Elements / Type) e as colunas de entrada. */
function findLayout(sheet: XSheet) {
  for (let r = 1; r <= Math.min(sheet.maxRow, 40); r++) {
    const cols = sheet.rows.get(r);
    if (!cols) continue;
    let type = 0;
    let machine = 0;
    let work = 0;
    const labels = new Map<string, number>();
    for (const c of cols.keys()) {
      const t = norm(cellText(sheet, r, c));
      if (t === "type" || t === "tipo") type = c;
      else if (t === "machine no." || t === "machine no" || t === "machine number") machine = c;
      else if (t === "work elements") work = c;
      if (t) labels.set(t, c);
    }
    if (type && (machine || work)) {
      const nameCol = machine ? machine + 1 : work - 1;
      return {
        header: r,
        type,
        machine: machine || 0,
        name: nameCol,
        read: [type + 1, type + 10] as [number, number],
        total: {
          MANUAL: labels.get("manual work"),
          MACHINE: labels.get("machine element time"),
          WALK: labels.get("walk time"),
          WAIT: labels.get("forced wait for machine cycle"),
        } as Record<ActivityType, number | undefined>,
      };
    }
  }
  return null;
}

/** Valor à direita de um rótulo (ex.: "Process Name:" → D6). */
function valueRightOf(sheet: XSheet, label: RegExp, maxCols: number) {
  for (let r = 1; r <= Math.min(sheet.maxRow, 12); r++) {
    const cols = sheet.rows.get(r);
    if (!cols) continue;
    for (const c of cols.keys()) {
      const t = norm(cellText(sheet, r, c));
      if (!t || !label.test(t)) continue;
      for (let k = c + 1; k <= c + maxCols; k++) {
        const cell = cols.get(k);
        if (cell && (cell.value !== null || cell.formula)) return { row: r, col: k, cell };
      }
    }
  }
  return null;
}

export function parseWctSheet(sheet: XSheet): WctParsed | null {
  const lay = findLayout(sheet);
  if (!lay) return null;
  const proc = valueRightOf(sheet, /^process name:?$/, 6);
  const proj = valueRightOf(sheet, /^project:?$/, 6);
  const takt = valueRightOf(sheet, /^takt time \(tt\):?$/, 3);
  const dct = valueRightOf(sheet, /^design ct \(dct\):?$/, 3);
  const pcs = valueRightOf(sheet, /^number of pcs\/cycle:?$/, 3);
  const maxCt = valueRightOf(sheet, /^max operator ct:?$/, 3);
  const constant = (x: ReturnType<typeof valueRightOf>) => (x && !x.cell.formula && typeof x.cell.value === "number" && x.cell.value > 0 ? x.cell.value : null);

  const rows: WctRow[] = [];
  const titles: string[] = [];
  const noType: number[] = [];
  const noTime: number[] = [];
  const excelSkipped: number[] = [];
  let op = -1; // operador atual (-1: ainda nenhum)
  let count = 0; // elementos do operador atual
  let pendingBreak = true;
  const last = Math.min(sheet.maxRow, lay.header + 400);
  for (let r = lay.header + 1; r <= last; r++) {
    const label = norm([2, 3, 4, 5, 6].map((c) => cellText(sheet, r, c)).join(" "));
    if (/non-cyclic|total times/.test(label)) break;
    const raw = sheet.rows.get(r)?.get(lay.name)?.value;
    const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
    const typeText = norm(cellText(sheet, r, lay.type));
    const readings: number[] = [];
    for (let c = lay.read[0]; c <= lay.read[1]; c++) {
      const v = cellNumber(sheet, r, c);
      if (v !== null && v >= 0) readings.push(v);
    }
    const hasTime = readings.some((v) => v > 0) || (readings.length > 0 && !!typeText);
    if (!name && !typeText && !hasTime) {
      if (count > 0) pendingBreak = true; // linha em branco separa um operador do próximo
      continue;
    }
    if (!name) continue; // tempo solto sem descrição: ignorado
    const type = TYPE[typeText];
    // título do operador: linha com texto, sem tipo e sem tempo
    if (!typeText && !hasTime) {
      if (pendingBreak) {
        op++;
        count = 0;
        pendingBreak = false;
        titles[op] = name;
      }
      continue;
    }
    if (pendingBreak || op < 0) {
      op++;
      count = 0;
      pendingBreak = false;
      titles[op] = titles[op] ?? "";
    }
    const act: ActivityType = type ?? "MANUAL";
    if (!type) noType.push(r);
    const seconds = readings.length ? readings.reduce((a, b) => a + b, 0) / readings.length : 0;
    if (!readings.length || seconds <= 0) noTime.push(r);
    // o Excel guarda o resultado de cada linha numa coluna conforme o tipo; vazia sem fórmula = linha não somada
    const totalCol = lay.total[act];
    if (totalCol && readings.length) {
      const cell = sheet.rows.get(r)?.get(totalCol);
      if (!cell || (cell.value === null && !cell.formula)) excelSkipped.push(r);
    }
    const stationRaw = lay.machine ? sheet.rows.get(r)?.get(lay.machine)?.value : null;
    rows.push({
      row: r,
      operator: op,
      name,
      type: act,
      station: stationRaw === null || stationRaw === undefined ? "" : String(stationRaw).trim(),
      seconds,
      readings: readings.length,
    });
    count++;
  }
  const pcsV = pcs && typeof pcs.cell.value === "number" ? pcs.cell.value : null;
  return {
    sheetName: sheet.name,
    processName: proc && typeof proc.cell.value === "string" ? proc.cell.value.replace(/\s+/g, " ").trim() : "",
    project: proj && typeof proj.cell.value === "string" ? proj.cell.value.replace(/\s+/g, " ").trim() : proj && typeof proj.cell.value === "number" ? String(proj.cell.value) : "",
    targetCt: constant(takt) ?? constant(dct),
    piecesPerCycle: pcsV,
    excelMaxCt: maxCt && typeof maxCt.cell.value === "number" && maxCt.cell.value > 0 ? maxCt.cell.value : null,
    titles: Array.from({ length: op + 1 }, (_, i) => titles[i] ?? ""),
    rows,
    operatorCount: op + 1,
    issues: { noType, noTime, excelSkipped },
  };
}

export interface WctFile {
  /** abas "SWC…" que têm elementos, na ordem do arquivo */
  sheets: WctParsed[];
}

/** Lê o arquivo e devolve as abas SWC com elementos (um modelo em branco devolve lista vazia). */
export async function parseWctFile(buf: ArrayBuffer): Promise<WctFile> {
  const wb: XWorkbook = await readWorkbook(buf);
  // As abas "Example" do modelo oficial trazem dados de exemplo: não são importadas.
  const real = wb.sheetNames.filter((n) => !/example|exemplo|ejemplo/i.test(n));
  const names = real.filter((n) => /swc/i.test(n));
  const candidates = names.length ? names : real.slice(0, 12);
  const sheets: WctParsed[] = [];
  for (const n of candidates) {
    const p = parseWctSheet(await wb.loadSheet(n));
    if (p && p.rows.length) sheets.push(p);
  }
  // Abas com "Process Name" preenchido primeiro: o modelo oficial traz linhas de exemplo na aba STD sem nome de processo.
  sheets.sort((a, b) => Number(!!b.processName) - Number(!!a.processName));
  return { sheets };
}

// ---------- do WCT para o cenário ----------
export const MAX_OPERATORS = 30;
const CATEGORY: Record<ActivityType, ValueCategory> = { MANUAL: "VA", MACHINE: "VA", WALK: "NVA", WAIT: "NVA" };

/** Nome provisório da estação: o Excel só traz o número; o usuário escolhe a máquina certa depois. */
export const stationName = (prefix: string, no: string) => `${prefix} ${no}`;

export interface WctBuilt {
  error: WctImportError | null;
  operators: Operator[];
  elements: WorkElement[];
  /** nomes provisórios usados (pendentes de definição) */
  stations: string[];
}

/** Monta operadores e elementos. `existing` permite juntar a operadores já existentes pelo nome ("Op 1"). */
export function buildFromWct(p: WctParsed, model: string, stationPrefix: string, existing?: Pick<YamazumiData, "operators">): WctBuilt {
  const fail = (error: WctImportError): WctBuilt => ({ error, operators: [], elements: [], stations: [] });
  if (!p.rows.length) return fail("NO_ROWS");
  if (p.operatorCount > MAX_OPERATORS) return fail("TOO_MANY_OPERATORS");
  if (!model.trim()) return fail("NO_MODEL");
  const byLabel = new Map((existing?.operators ?? []).map((o) => [norm(o.label), o]));
  const made: Operator[] = [];
  const used: Operator[] = [];
  for (let i = 0; i < p.operatorCount; i++) {
    const label = `Op ${i + 1}`;
    let o = byLabel.get(norm(label));
    if (!o) {
      o = { id: uid(), label };
      made.push(o);
    }
    used.push(o);
  }
  const stations = new Set<string>();
  const elements: WorkElement[] = p.rows.map((r) => {
    const machine = r.station ? stationName(stationPrefix, r.station) : "";
    if (machine) stations.add(machine);
    return {
      id: uid(),
      operatorId: used[r.operator].id,
      name: r.name,
      valueCategory: CATEGORY[r.type],
      activityType: r.type,
      ...(machine ? { machine, machinePending: true } : {}),
      times: r.seconds > 0 ? { [model.trim()]: Math.round(r.seconds * 100) / 100 } : {},
    };
  });
  return { error: null, operators: made, elements, stations: [...stations] };
}

export const WCT_ERROR_TEXT: Record<WctImportError | "PROTECTED" | "NOT_XLSX" | "TOO_BIG" | "BROKEN", string> = {
  NO_SWC: "No work elements were found in this file. Use the WCT table (SWC sheet) with the elements filled in.",
  NO_ROWS: "No work elements were found in this file. Use the WCT table (SWC sheet) with the elements filled in.",
  TOO_MANY_OPERATORS: "The file has more than 30 operators.",
  NO_MODEL: "Enter a family name.",
  PROTECTED: "This file is protected by a confidentiality label. Save an unprotected copy in Excel and try again.",
  NOT_XLSX: "This is not an Excel file (.xlsx or .xlsm).",
  TOO_BIG: "This file is too large to import.",
  BROKEN: "This Excel file could not be read.",
};
