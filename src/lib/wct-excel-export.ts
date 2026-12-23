// Exportação do cenário para o modelo oficial da Nexteer (07-1-5-F53 WCT.xlsm), preenchendo a aba
// "SWC-NO STD MOTION Template". É o caminho inverso de wct-excel-import.ts: o que o importador lê é o que se escreve aqui.
// O arquivo é o próprio modelo: macros (vbaProject.bin), gráficos, imagens e formatação continuam como estavam.
// Só mudam a aba preenchida, o workbook.xml (recálculo ao abrir) e a remoção da calcChain (a lista de cálculo antiga).
import { colIndex, colLetters } from "./xlsx-read";
import { partText, readZipParts, textPart, writeZip, ZipError, type ZipPart } from "./zip-write";
import { timeFor, weightedSeconds, type ActivityType, type YamazumiData } from "./yamazumi-domain";

export const WCT_EXPORT_SHEET = "SWC-NO STD MOTION Template";
/** linhas de elementos da aba (as de baixo são de trabalho não cíclico e têm gráficos próprios) */
export const FIRST_ROW = 11;
export const LAST_ROW = 35;
export const ROW_CAPACITY = LAST_ROW - FIRST_ROW + 1;
/** valor de `model` que exporta o tempo ponderado pelo mix (só quando o cenário está em modo mix) */
export const WCT_EXPORT_MIX = "";

export type WctExportErrorCode = "NO_SHEET" | "NO_ELEMENTS" | "NO_FIT" | "NO_MODEL" | "PROTECTED" | "BROKEN";
export class WctExportError extends Error {
  constructor(public code: WctExportErrorCode) {
    super(code);
  }
}
export const WCT_EXPORT_ERROR_TEXT: Record<WctExportErrorCode, string> = {
  NO_SHEET: "The Nexteer WCT template has no table sheet to fill.",
  NO_ELEMENTS: "This scenario has no work elements to export.",
  NO_FIT: "The first operator has more elements than the Excel table holds (25 rows). Nothing was exported.",
  NO_MODEL: "Choose a family to export.",
  PROTECTED: "The template is protected by a confidentiality label and cannot be filled.",
  BROKEN: "The Excel template could not be read.",
};

export interface WctExportInput {
  /** nome do cenário → "Process Name" */
  name: string;
  data: YamazumiData;
  targetCt: number | null;
  /** nome do modelo cujos tempos serão exportados; WCT_EXPORT_MIX = tempo ponderado pelo mix */
  model?: string;
  date?: Date;
}
export interface WctExportResult {
  bytes: Uint8Array;
  sheet: string;
  /** texto escrito em "Project" */
  modelLabel: string;
  operators: number;
  elements: number;
  /** operadores que não couberam na tabela (não são cortados pela metade) */
  omitted: { operator: string; elements: number }[];
  /** número de máquina (coluna Machine No., 1 a 20) usado para cada máquina do cenário */
  machineNumbers: { no: number; name: string }[];
  /** elementos exportados sem tempo */
  noTime: string[];
}

/** Opções de modelo para exportar. */
export function exportModelOptions(d: YamazumiData): { value: string; label: string }[] {
  const each = d.models.map((m) => ({ value: m.model, label: m.model }));
  return d.modelMode === "WEIGHTED_MIX" ? [{ value: WCT_EXPORT_MIX, label: "Weighted mix" }, ...each] : each;
}

const TYPE_TEXT: Record<ActivityType, string> = { MANUAL: "Manual", MACHINE: "Machine", WALK: "Walk", WAIT: "Wait" };
const STATION_PREFIX = /^(?:station|estação|estacao)\s+(\d{1,3})$/i;

export interface PlannedRow {
  /** blank = linha em branco que separa um operador do próximo (com o número de operador vazio no Excel) */
  kind: "title" | "blank" | "element";
  text: string;
  /** 0 = primeiro operador */
  operator: number;
  type?: ActivityType;
  station?: number | null;
  seconds?: number;
}

/** Distribui operadores e elementos nas linhas da tabela: um título por operador (separa os operadores no Excel) e os elementos. */
export function planRows(
  d: YamazumiData,
  model: string,
): { rows: PlannedRow[]; omitted: WctExportResult["omitted"]; machineNumbers: WctExportResult["machineNumbers"]; noTime: string[]; operators: number; elements: number; total: number } {
  const mix = model === WCT_EXPORT_MIX;
  const secs = (e: YamazumiData["elements"][number]) => (mix ? weightedSeconds(e, d.models) : timeFor(e, model));
  // números de máquina: "Estação 20" volta como 20 (é o que a importação cria); as demais máquinas recebem o menor número livre
  const names: string[] = [];
  for (const e of d.elements) {
    const m = (e.machine ?? "").trim();
    if (m && !names.includes(m)) names.push(m);
  }
  const used = new Set<number>();
  const byName = new Map<string, number>();
  for (const n of names) {
    const hit = STATION_PREFIX.exec(n);
    if (hit && Number(hit[1]) > 0 && !used.has(Number(hit[1]))) {
      byName.set(n, Number(hit[1]));
      used.add(Number(hit[1]));
    }
  }
  let next = 1;
  for (const n of names) {
    if (byName.has(n)) continue;
    while (used.has(next)) next++;
    byName.set(n, next);
    used.add(next);
  }
  const machineNumbers = [...byName.entries()].map(([name, no]) => ({ no, name })).sort((a, b) => a.no - b.no);

  const blocks = d.operators
    .map((o, index) => ({ label: o.label, index, els: d.elements.filter((e) => e.operatorId === o.id) }))
    .filter((b) => b.els.length > 0);
  if (!blocks.length) return { rows: [], omitted: [], machineNumbers, noTime: [], operators: 0, elements: 0, total: 0 };

  // Um operador termina numa linha em branco (é o que a importação e o Excel reconhecem). Com espaço sobrando, cada operador
  // ganha também uma linha de título com o nome; se não couber, ficam só as linhas em branco e os elementos.
  const pick = (titles: boolean) => {
    const kept: typeof blocks = [];
    const dropped: typeof blocks = [];
    let used = 0;
    blocks.forEach((b, i) => {
      const need = b.els.length + (titles ? (i === 0 ? 1 : 2) : i === 0 ? 0 : 1);
      if (used + need <= ROW_CAPACITY && !dropped.length) {
        kept.push(b);
        used += need;
      } else dropped.push(b);
    });
    return { kept, dropped };
  };
  let titles = true;
  let { kept, dropped } = pick(true);
  if (dropped.length) {
    titles = false;
    ({ kept, dropped } = pick(false));
  }
  const rows: PlannedRow[] = [];
  const noTime: string[] = [];
  kept.forEach((b, i) => {
    if (i > 0) rows.push({ kind: "blank", text: "", operator: i });
    if (titles) rows.push({ kind: "title", text: b.label, operator: i });
    for (const e of b.els) {
      const s = secs(e);
      if (!(s > 0)) noTime.push(e.name);
      const m = (e.machine ?? "").trim();
      rows.push({ kind: "element", text: e.name, operator: i, type: e.activityType, station: m ? (byName.get(m) ?? null) : null, seconds: s });
    }
  });
  return {
    rows,
    omitted: dropped.map((b) => ({ operator: b.label, elements: b.els.length })),
    machineNumbers,
    noTime,
    operators: kept.length,
    elements: kept.reduce((t, b) => t + b.els.length, 0),
    total: blocks.length,
  };
}

// ---------- edição do XML da aba ----------
/** `cache` = só o valor guardado de uma célula que já tem fórmula (a fórmula fica como está) */
export type CellValue = { t: "n"; v: number } | { t: "s"; v: string } | { t: "blank" } | { t: "cache"; v: number | string };

/** caracteres que o XML não aceita (controles, exceto tab, quebra de linha e retorno) */
const xmlSafe = (s: string) =>
  [...s]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 0xfffe && c !== 0xffff);
    })
    .join("");
const escXml = (s: string) =>
  xmlSafe(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const num = (n: number) => String(Number.isFinite(n) ? Number(n.toFixed(6)) : 0);

/** Troca só o valor guardado de uma célula com fórmula, mantendo a fórmula e os atributos. Sem fórmula, devolve a célula como está. */
function cachedXml(old: string, v: number | string): string {
  const f = /<f\b[^>]*?\/>|<f\b[^>]*?>[\s\S]*?<\/f>/.exec(old);
  if (!f) return old;
  const attrs = old.slice(2, old.indexOf(">")).replace(/\/$/, "").replace(/\st="[^"]*"/, "");
  return typeof v === "string" ? `<c${attrs} t="str">${f[0]}<v>${escXml(v)}</v></c>` : `<c${attrs}>${f[0]}<v>${num(v)}</v></c>`;
}

function cellXml(ref: string, style: string | undefined, v: Exclude<CellValue, { t: "cache" }>): string {
  const s = style ? ` s="${style}"` : "";
  if (v.t === "blank") return `<c r="${ref}"${s}/>`;
  if (v.t === "n") return `<c r="${ref}"${s}><v>${num(v.v)}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escXml(v.v.slice(0, 32000))}</t></is></c>`;
}

const CELL_RE = /<c\s[^>]*?\/>|<c\s[^>]*?>[\s\S]*?<\/c>/g;

/** Troca células de uma aba mantendo estilo (atributo s) e tudo o mais; a célula perde fórmula e valor antigos. */
export function patchSheetXml(xml: string, edits: Map<string, CellValue>): string {
  const byRow = new Map<number, Map<number, CellValue>>();
  for (const [ref, v] of edits) {
    const m = /^([A-Z]{1,3})(\d+)$/.exec(ref);
    if (!m) throw new WctExportError("BROKEN");
    const r = Number(m[2]);
    const cols = byRow.get(r) ?? new Map<number, CellValue>();
    cols.set(colIndex(m[1]), v);
    byRow.set(r, cols);
  }
  let out = xml;
  for (const [r, cols] of byRow) {
    const open = new RegExp(`<row r="${r}"(?=[\\s>/])[^>]*>`).exec(out);
    if (!open) throw new WctExportError("BROKEN");
    const selfClosing = open[0].endsWith("/>");
    const start = open.index;
    const innerStart = start + open[0].length;
    const end = selfClosing ? innerStart : out.indexOf("</row>", innerStart);
    if (end < 0) throw new WctExportError("BROKEN");
    const inner = selfClosing ? "" : out.slice(innerStart, end);
    const cells = new Map<number, string>();
    const style = new Map<number, string>();
    for (const m of inner.matchAll(CELL_RE)) {
      const ref = /\sr="([A-Z]{1,3})\d+"/.exec(m[0]);
      if (!ref) continue;
      const c = colIndex(ref[1]);
      cells.set(c, m[0]);
      const s = /\ss="(\d+)"/.exec(m[0].slice(0, m[0].indexOf(">")));
      if (s) style.set(c, s[1]);
    }
    for (const [c, v] of cols) {
      if (v.t === "cache") {
        const old = cells.get(c);
        if (old) cells.set(c, cachedXml(old, v.v));
      } else cells.set(c, cellXml(`${colLetters(c)}${r}`, style.get(c), v));
    }
    const body = [...cells.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]).join("");
    const head = selfClosing ? open[0].slice(0, -2) + ">" : open[0];
    const tail = selfClosing ? "</row>" : "";
    out = out.slice(0, start) + head + body + tail + out.slice(selfClosing ? innerStart : end);
  }
  return out;
}

/** Caminho da aba dentro do zip, pelo nome. */
function sheetPath(workbookXml: string, relsXml: string, name: string): string | null {
  const esc = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  let rid = "";
  for (const m of workbookXml.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const n = /\sname="([^"]*)"/.exec(" " + m[1]);
    const r = /\sr:id="([^"]*)"/.exec(" " + m[1]);
    if (n && r && esc(n[1]) === name) rid = r[1];
  }
  if (!rid) return null;
  for (const m of relsXml.matchAll(/<Relationship\s([^>]*?)\/?>/g)) {
    const id = /\sId="([^"]*)"/.exec(" " + m[1]);
    const t = /\sTarget="([^"]*)"/.exec(" " + m[1]);
    if (id && t && id[1] === rid) return t[1].startsWith("/") ? t[1].slice(1) : `xl/${t[1]}`;
  }
  return null;
}

/**
 * Valores que o Excel guarda nas colunas calculadas do modelo (fórmulas que ficam como estão): Manual Work (U), Machine Element Time (V),
 * Walk Time (W), Forced Wait (X), Operator # (Y), Operator Clock (Z) e o início do elemento (AN), mais os totais e o "Max Operator CT".
 * Assim o arquivo mostra os tempos nos campos certos mesmo antes de o Excel recalcular (Modo de Exibição Protegido, cálculo manual).
 * As regras são as das fórmulas do modelo; ao abrir com a edição habilitada o Excel recalcula tudo (inclusive os gráficos).
 */
export function computeCachedValues(rows: PlannedRow[], takt: number | null): Map<string, CellValue> {
  const n = ROW_CAPACITY;
  const cols = { MANUAL: Array<number>(n).fill(0), MACHINE: Array<number>(n).fill(0), WALK: Array<number>(n).fill(0), WAIT: Array<number>(n).fill(0) };
  rows.forEach((r, i) => {
    if (i < n && r.kind === "element" && r.type && r.seconds && r.seconds > 0) cols[r.type][i] = r.seconds;
  });
  const rowSum = (i: number) => cols.MANUAL[i] + cols.MACHINE[i] + cols.WALK[i] + cols.WAIT[i];
  const remaining = Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) remaining[i] = remaining[i + 1] + rowSum(i);
  // Operator #: a primeira linha é 1; sem tempo daí para baixo fica vazio; depois de uma linha vazia soma 1 ao último número
  const Y: (number | "")[] = [];
  for (let i = 0; i < n; i++) {
    if (rows[i]?.kind === "blank" || remaining[i] <= 0) Y.push("");
    else if (i === 0) Y.push(1);
    else if (Y[i - 1] !== "") Y.push(Y[i - 1]);
    else {
      let v: number | "" = "";
      for (let k = 2; k <= 5 && v === ""; k++) {
        const y = i - k >= 0 ? Y[i - k] : "";
        if (y !== "") v = y + 1;
      }
      Y.push(v === "" ? (i - 6 >= 0 && Y[i - 6] !== "" ? (Y[i - 6] as number) + 1 : 1) : v);
    }
  }
  const Z: number[] = [];
  const AN: number[] = [];
  for (let i = 0; i < n; i++) {
    AN.push(i === 0 ? 0 : Z[i - 1]);
    Z.push(Y[i] === "" ? 0 : AN[i] + cols.MANUAL[i] + cols.WALK[i] + cols.WAIT[i]);
  }
  const edits = new Map<string, CellValue>();
  const put = (ref: string, v: number | string) => edits.set(ref, { t: "cache", v });
  for (let i = 0; i < n; i++) {
    const r = FIRST_ROW + i;
    put(`U${r}`, cols.MANUAL[i]);
    put(`V${r}`, cols.MACHINE[i]);
    put(`W${r}`, cols.WALK[i]);
    put(`X${r}`, cols.WAIT[i]);
    if (rows[i]?.kind !== "blank") put(`Y${r}`, Y[i]);
    put(`Z${r}`, Z[i]);
    put(`AN${r}`, AN[i]);
  }
  put(`AN${LAST_ROW + 1}`, Z[n - 1]);
  const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
  put(`U${LAST_ROW + 2}`, sum(cols.MANUAL));
  put(`W${LAST_ROW + 2}`, sum(cols.WALK));
  put(`X${LAST_ROW + 2}`, sum(cols.WAIT));
  // Max Operator CT: o maior entre o relógio final dos operadores e o maior tempo de uma linha (inclui o ciclo da máquina)
  const maxCt = Math.max(0, ...Z, ...Array.from({ length: n }, (_, i) => rowSum(i)));
  put("BA37", Math.max(0, ...AN, Z[n - 1]));
  put("BH37", maxCt);
  put("AP6", maxCt);
  put("AT7", maxCt);
  if (!takt) put("AT6", maxCt);
  put("AR5", takt && takt < maxCt ? "Takt Time is less than Operator Cycle Time" : "");
  return edits;
}

/** Número de série de data do Excel (dias desde 30/12/1899), pela data local. */
export const excelDate = (d: Date) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);

/** Preenche o modelo e devolve o .xlsm pronto. `template` são os bytes do modelo oficial. */
export async function exportWctToExcel(template: Uint8Array, input: WctExportInput): Promise<WctExportResult> {
  const d = input.data;
  const options = exportModelOptions(d);
  const model = input.model ?? options[0]?.value;
  if (model === undefined || !options.some((o) => o.value === model)) throw new WctExportError("NO_MODEL");
  const plan = planRows(d, model);
  if (!plan.total) throw new WctExportError("NO_ELEMENTS");
  if (!plan.operators) throw new WctExportError("NO_FIT");
  const modelLabel = options.find((o) => o.value === model)?.label === "Weighted mix" ? "Mix" : model;

  let parts: ZipPart[];
  try {
    parts = readZipParts(template);
  } catch (e) {
    throw new WctExportError(e instanceof ZipError ? e.code : "BROKEN");
  }
  const get = (name: string) => parts.find((p) => p.name === name);
  const wbPart = get("xl/workbook.xml");
  const relsPart = get("xl/_rels/workbook.xml.rels");
  const typesPart = get("[Content_Types].xml");
  if (!wbPart || !relsPart || !typesPart) throw new WctExportError("BROKEN");
  const [wbXml, relsXml, typesXml] = await Promise.all([partText(wbPart), partText(relsPart), partText(typesPart)]);
  const path = sheetPath(wbXml, relsXml, WCT_EXPORT_SHEET);
  const sheetPart = path ? get(path) : undefined;
  if (!path || !sheetPart) throw new WctExportError("NO_SHEET");

  // células a escrever
  const edits = new Map<string, CellValue>();
  edits.set("D4", { t: "n", v: excelDate(input.date ?? new Date()) });
  edits.set("D5", { t: "s", v: modelLabel });
  edits.set("D6", { t: "s", v: input.name });
  // takt digitado (a fórmula do modelo repetiria o maior ciclo); sem takt, as fórmulas do modelo ficam como estão
  if (input.targetCt && input.targetCt > 0) edits.set("AT6", { t: "n", v: input.targetCt });
  plan.rows.forEach((r, i) => {
    const row = FIRST_ROW + i;
    if (r.kind === "blank") {
      // o Excel começa um novo operador depois de uma linha com o número de operador vazio
      edits.set(`Y${row}`, { t: "blank" });
      return;
    }
    edits.set(`D${row}`, { t: "s", v: r.text });
    if (r.kind === "title") return;
    edits.set(`C${row}`, r.station ? { t: "n", v: r.station } : { t: "blank" });
    edits.set(`I${row}`, { t: "s", v: TYPE_TEXT[r.type ?? "MANUAL"] });
    edits.set(`J${row}`, r.seconds && r.seconds > 0 ? { t: "n", v: r.seconds } : { t: "blank" });
  });
  // valores guardados nas colunas calculadas (a fórmula continua lá), para os tempos aparecerem nos campos certos sem recálculo
  for (const [ref, v] of computeCachedValues(plan.rows, input.targetCt && input.targetCt > 0 ? input.targetCt : null)) if (!edits.has(ref)) edits.set(ref, v);
  const sheetXml = patchSheetXml(await partText(sheetPart), edits);

  // recálculo ao abrir (totais, gráficos) e fim da calcChain antiga, que não vale mais
  const wbNew = /<calcPr\b[^>]*?\/>/.test(wbXml)
    ? wbXml.replace(/<calcPr\b([^>]*?)\/>/, (m, a: string) => (/fullCalcOnLoad=/.test(a) ? m : `<calcPr${a} fullCalcOnLoad="1"/>`))
    : wbXml.replace("</workbook>", '<calcPr fullCalcOnLoad="1"/></workbook>');
  const relsNew = relsXml.replace(/<Relationship\s[^>]*?calcChain[^>]*?\/>/g, "");
  const typesNew = typesXml.replace(/<Override\s[^>]*?calcChain[^>]*?\/>/g, "");

  const changed = new Map<string, ZipPart>();
  changed.set(sheetPart.name, await textPart(sheetPart.name, sheetXml, sheetPart));
  changed.set(wbPart.name, await textPart(wbPart.name, wbNew, wbPart));
  changed.set(relsPart.name, await textPart(relsPart.name, relsNew, relsPart));
  changed.set(typesPart.name, await textPart(typesPart.name, typesNew, typesPart));
  const outParts = parts.filter((p) => p.name !== "xl/calcChain.xml").map((p) => changed.get(p.name) ?? p);

  return {
    bytes: writeZip(outParts),
    sheet: WCT_EXPORT_SHEET,
    modelLabel,
    operators: plan.operators,
    elements: plan.elements,
    omitted: plan.omitted,
    machineNumbers: plan.machineNumbers,
    noTime: plan.noTime,
  };
}

/** Nome de arquivo seguro a partir do nome do cenário. */
export function exportFileName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 _.-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `${base || "WCT"} - WCT.xlsm`;
}
