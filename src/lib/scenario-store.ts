// Persistência no SharePoint: vários dimensionamentos (um por célula ou fluxo). Cada linha das listas de dados
// leva a chave do seu dimensionamento; a lista de dimensionamentos guarda parâmetros e o resumo do último salvamento.
import type { IOperationResult } from "@microsoft/managed-apps/data";
import {
  Dimensionamentos_048bfbService,
  Etapas_048bfbService,
  Fluxo_048bfbService,
  Maquinas_048bfbService,
  Modelos_048bfbService,
  Setups_048bfbService,
  TemposCiclo_048bfbService,
} from "../../generated";
import type { IGetAllOptions } from "../../generated/models/CommonModels";
import type { Continuation, Page } from "@/components/paged-list";
import type { Premise, Recommendation, Scenario } from "@/lib/buffer-engine";
import type { FlowAnalysis } from "@/lib/flow-engine";
import { escapeODataStringLiteral, logConnectorFailure } from "@/lib/connector-safety";

export const SHAREPOINT_SITE =
  "https://nexteerautomotive.sharepoint.com/sites/dimensionamento-de-buffer-wip-048bfb-e2e958";
export const PAGE_SIZE = 500;
export const INDEX_PAGE_SIZE = 60;
export const INDEX_QUERY_PREFIX = ["dimensionamentos", SHAREPOINT_SITE] as const;
export const SCENARIO_QUERY_PREFIX = ["dimensionamento", SHAREPOINT_SITE] as const;
export const JACKET_KEY = "jaqueta-v3";
export const DRAFT_ROUTE_KEY = "novo";
const PREMISES: Premise[] = ["planilha", "sincronizada", "plena"];

export type ListKey = "etapas" | "modelos" | "maquinas" | "fluxo" | "tempos" | "setups";
export const LIST_KEYS: ListKey[] = ["etapas", "modelos", "maquinas", "fluxo", "tempos", "setups"];
export const LIST_LABEL: Record<ListKey, string> = {
  etapas: "Etapas",
  modelos: "Famílias",
  maquinas: "Máquinas",
  fluxo: "Fluxo",
  tempos: "Tempos de ciclo",
  setups: "Setups",
};

export type FieldValue = string | number | boolean | null;
export type Fields = Record<string, FieldValue>;
export type SpRow = Record<string, unknown> & { ID?: number };
export type ListRows = Record<ListKey, SpRow[]>;
export type ListPages = Record<ListKey, Page<SpRow, string>>;
export type Snapshot = Record<ListKey, Map<string, { id: number; fields: Fields }[]>>;
export type Settings = Pick<Scenario, "name" | "premise" | "hoursPerDay" | "maxUtil" | "fixedCycleH" | "safetyH" | "demandUnit" | "daysPerWeek" | "campaignModel" | "campaignQty">;
export type Meta = { planta: string; celula: string; descricao: string; anotacoes: string; status?: string };
export type HeaderSnapshot = { id: number; fields: Fields };

type FieldType = "text" | "number" | "boolean";
const FIELD_TYPE: Record<string, FieldType> = {
  Title: "text",
  Chave: "text",
  ChaveDimensionamento: "text",
  Ordem: "number",
  Ativo: "boolean",
  Continuo: "boolean",
  Campanha: "number",
  DemandaDia: "number",
  OEE: "number",
  SetupPadrao: "number",
  LotesPorCiclo: "number",
  Estacoes: "number",
  HorasExtras: "number",
  Observacao: "text",
  CodigoBuffer: "text",
  NomeBuffer: "text",
  ChaveModelo: "text",
  ChaveEtapa: "text",
  ChaveMaquina: "text",
  PecasContenedor: "number",
  CT: "number",
  De: "text",
  Para: "text",
  Minutos: "number",
  Planta: "text",
  Celula: "text",
  Descricao: "text",
  Anotacoes: "text",
  Status: "text",
  Premissa: "text",
  HorasDia: "number",
  UtilMax: "number",
  TrocaHoras: "number",
  SegurancaHoras: "number",
  DemandaUnidade: "text",
  DiasSemana: "number",
  CampanhaModelo: "text",
  CampanhaQtd: "number",
  TotalPecas: "number",
  TotalContenedores: "number",
  PicoPecas: "number",
  CicloHoras: "number",
  Gargalo: "text",
  NumModelos: "number",
  NumMaquinas: "number",
  AlertasAlta: "number",
  ResumoFluxo: "text",
};

export const LIST_FIELDS: Record<ListKey, string[]> = {
  etapas: ["Title", "ChaveDimensionamento", "Chave", "Ordem", "CodigoBuffer", "NomeBuffer"],
  modelos: ["Title", "ChaveDimensionamento", "Chave", "Ordem", "Ativo", "Continuo", "Campanha", "DemandaDia"],
  maquinas: ["Title", "ChaveDimensionamento", "Chave", "Ordem", "OEE", "SetupPadrao", "LotesPorCiclo", "Estacoes", "HorasExtras", "Observacao"],
  fluxo: ["Title", "ChaveDimensionamento", "ChaveModelo", "ChaveEtapa", "ChaveMaquina", "PecasContenedor"],
  tempos: ["Title", "ChaveDimensionamento", "ChaveMaquina", "ChaveModelo", "CT"],
  setups: ["Title", "ChaveDimensionamento", "ChaveMaquina", "De", "Para", "Minutos"],
};

export const HEADER_FIELDS = [
  "Title",
  "Chave",
  "Planta",
  "Celula",
  "Descricao",
  "Anotacoes",
  "Status",
  "Premissa",
  "HorasDia",
  "UtilMax",
  "TrocaHoras",
  "SegurancaHoras",
  "DemandaUnidade",
  "DiasSemana",
  "CampanhaModelo",
  "CampanhaQtd",
  "TotalPecas",
  "TotalContenedores",
  "PicoPecas",
  "CicloHoras",
  "Gargalo",
  "NumModelos",
  "NumMaquinas",
  "AlertasAlta",
  "ResumoFluxo",
];

// ---------- serviços gerados ----------
type Adapter = {
  op: string;
  getAll: (o: IGetAllOptions) => Promise<IOperationResult<SpRow[]>>;
  create: (f: Fields) => Promise<IOperationResult<SpRow>>;
  update: (id: string, f: Fields) => Promise<IOperationResult<SpRow>>;
  remove: (id: string) => Promise<void>;
};

type GeneratedTable<R, W> = {
  getAll(options?: IGetAllOptions): Promise<IOperationResult<R[]>>;
  create(record: Omit<W, "ID">): Promise<IOperationResult<R>>;
  update(id: string, changedFields: Partial<Omit<W, "ID">>): Promise<IOperationResult<R>>;
  delete(id: string): Promise<void>;
};

function adapter<R, W>(op: string, svc: GeneratedTable<R, W>): Adapter {
  return {
    op,
    getAll: (o) => svc.getAll(o) as unknown as Promise<IOperationResult<SpRow[]>>,
    create: (f) => svc.create(f as unknown as Omit<W, "ID">) as unknown as Promise<IOperationResult<SpRow>>,
    update: (id, f) =>
      svc.update(id, f as unknown as Partial<Omit<W, "ID">>) as unknown as Promise<IOperationResult<SpRow>>,
    remove: (id) => svc.delete(id),
  };
}

const ADAPTERS: Record<ListKey, Adapter> = {
  etapas: adapter("Etapas_048bfbService", Etapas_048bfbService),
  modelos: adapter("Modelos_048bfbService", Modelos_048bfbService),
  maquinas: adapter("Maquinas_048bfbService", Maquinas_048bfbService),
  fluxo: adapter("Fluxo_048bfbService", Fluxo_048bfbService),
  tempos: adapter("TemposCiclo_048bfbService", TemposCiclo_048bfbService),
  setups: adapter("Setups_048bfbService", Setups_048bfbService),
};
const HEADER = adapter("Dimensionamentos_048bfbService", Dimensionamentos_048bfbService);

// ---------- chaves ----------
const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;
export const isScenarioKey = (k: unknown): k is string => typeof k === "string" && KEY_PATTERN.test(k) && k !== DRAFT_ROUTE_KEY;

export function newScenarioKey(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `d-${Date.now().toString(36)}-${rand}`;
}

// ---------- leitura paginada ----------
function continuationOf(value: unknown): Continuation<string> {
  if (value === null || value === undefined || value === "") return { kind: "none" };
  if (typeof value !== "string" || !/\S/.test(value)) return { kind: "invalid" };
  return { kind: "available", cursor: value };
}

async function fetchPageWith(a: Adapter, options: IGetAllOptions): Promise<Page<SpRow, string>> {
  const result = await a.getAll(options);
  if (!result.success) {
    logConnectorFailure(`${a.op}.getAll`, "table", result.error);
    throw result.error;
  }
  if (!Array.isArray(result.data)) throw new Error("Invalid connector row collection.");
  for (const row of result.data) {
    if (typeof row !== "object" || row === null) throw new Error("Invalid connector row.");
  }
  return { rows: result.data, continuation: continuationOf(result.skipToken) };
}

const scenarioFilter = (key: string) => `ChaveDimensionamento eq '${escapeODataStringLiteral(key)}'`;

export function fetchListPage(list: ListKey, key: string, cursor?: string): Promise<Page<SpRow, string>> {
  return fetchPageWith(ADAPTERS[list], { maxPageSize: PAGE_SIZE, skipToken: cursor, filter: scenarioFilter(key) });
}

export function fetchIndexPage(cursor: string | undefined): Promise<Page<SpRow, string>> {
  return fetchPageWith(HEADER, { maxPageSize: INDEX_PAGE_SIZE, skipToken: cursor });
}

export async function fetchHeaderRow(key: string): Promise<SpRow | null> {
  const page = await fetchPageWith(HEADER, { maxPageSize: 10, filter: `Chave eq '${escapeODataStringLiteral(key)}'` });
  const rows = page.rows.filter((r) => typeof r.ID === "number" && text(r, "Chave") === key);
  rows.sort((a, b) => (a.ID ?? 0) - (b.ID ?? 0));
  return rows[0] ?? null;
}

export type ScenarioData = { header: SpRow | null; pages: ListPages };

export async function fetchScenarioData(key: string): Promise<ScenarioData> {
  const [header, pages] = await Promise.all([
    fetchHeaderRow(key),
    Promise.all(LIST_KEYS.map((k) => fetchListPage(k, key))),
  ]);
  return { header, pages: Object.fromEntries(LIST_KEYS.map((k, i) => [k, pages[i]])) as ListPages };
}

// Todas as páginas de um dimensionamento: usado só em ações pedidas pelo usuário (cópia e exclusão).
async function fetchAllListRows(list: ListKey, key: string): Promise<SpRow[]> {
  const rows: SpRow[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < 200; n++) {
    const page = await fetchListPage(list, key, cursor);
    rows.push(...page.rows);
    if (page.continuation.kind === "none") return rows;
    if (page.continuation.kind === "invalid") throw new Error("Invalid continuation.");
    cursor = page.continuation.cursor;
  }
  throw new Error("Too many pages.");
}

export async function fetchScenarioRows(key: string): Promise<ListRows> {
  const all = await Promise.all(LIST_KEYS.map((k) => fetchAllListRows(k, key)));
  return Object.fromEntries(LIST_KEYS.map((k, i) => [k, all[i]])) as ListRows;
}

// ---------- normalização ----------
function normalize(field: string, v: unknown): FieldValue {
  const t = FIELD_TYPE[field] ?? "text";
  if (t === "number") return typeof v === "number" && Number.isFinite(v) ? v : null;
  if (t === "boolean") return typeof v === "boolean" ? v : null;
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "";
}

function same(field: string, a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  const t = FIELD_TYPE[field] ?? "text";
  if (t === "number") {
    const x = typeof a === "number" ? a : null;
    const y = typeof b === "number" ? b : null;
    if (x === null || y === null) return x === y;
    return Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  }
  if (t === "boolean") return (typeof a === "boolean" ? a : false) === (typeof b === "boolean" ? b : false);
  return String(a ?? "").replace(/\r\n/g, "\n").trim() === String(b ?? "").replace(/\r\n/g, "\n").trim();
}

const text = (r: SpRow, f: string) => normalize(f, r[f]) as string;
const numberOf = (r: SpRow, f: string) => normalize(f, r[f]) as number | null;
const boolOf = (r: SpRow, f: string) => normalize(f, r[f]) as boolean | null;

export function rowKey(list: ListKey, r: SpRow): string {
  switch (list) {
    case "etapas":
    case "modelos":
    case "maquinas":
      return text(r, "Chave") || `${list}-${r.ID ?? "novo"}`;
    case "fluxo":
      return `${text(r, "ChaveModelo")}|${text(r, "ChaveEtapa")}`;
    case "tempos":
      return `${text(r, "ChaveMaquina")}|${text(r, "ChaveModelo")}`;
    case "setups":
      return `${text(r, "ChaveMaquina")}|${text(r, "De")}|${text(r, "Para")}`;
  }
}

export function emptyRows(): ListRows {
  return Object.fromEntries(LIST_KEYS.map((k) => [k, []])) as unknown as ListRows;
}

export function buildSnapshot(rows: ListRows): Snapshot {
  const snap = {} as Snapshot;
  for (const list of LIST_KEYS) {
    const map = new Map<string, { id: number; fields: Fields }[]>();
    for (const r of rows[list]) {
      if (typeof r.ID !== "number") continue;
      const fields: Fields = {};
      for (const f of LIST_FIELDS[list]) fields[f] = normalize(f, r[f]);
      const key = rowKey(list, r);
      map.set(key, [...(map.get(key) ?? []), { id: r.ID, fields }]);
    }
    snap[list] = map;
  }
  return snap;
}

export function headerSnapshot(r: SpRow | null): HeaderSnapshot | null {
  if (!r || typeof r.ID !== "number") return null;
  const fields: Fields = {};
  for (const f of HEADER_FIELDS) fields[f] = normalize(f, r[f]);
  return { id: r.ID, fields };
}

// ---------- cabeçalho (lista de dimensionamentos) ----------
export type FlowSummary = {
  stages: string[];
  buffers: { code: string; name: string; pcs: number; containers: number; open: number }[];
};

export type Summary = {
  totalPcs: number | null;
  containers: number | null;
  peakPcs: number | null;
  cycleH: number | null;
  bottleneck: string;
  models: number | null;
  machines: number | null;
  highAlerts: number | null;
  flow: FlowSummary | null;
};

export type HeaderInfo = {
  id: number;
  key: string;
  settings: Settings;
  meta: Meta;
  summary: Summary;
  modified: string | null;
  editor: string | null;
};

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

function parseFlow(raw: string): FlowSummary | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.stages) || !Array.isArray(o.buffers)) return null;
  if (o.stages.length > 40 || o.buffers.length > 40) return null;
  if (!o.stages.every((s) => typeof s === "string")) return null;
  const buffers: FlowSummary["buffers"] = [];
  for (const b of o.buffers) {
    if (typeof b !== "object" || b === null) return null;
    const x = b as Record<string, unknown>;
    if (typeof x.code !== "string" || typeof x.name !== "string") return null;
    if (!finite(x.pcs) || !finite(x.containers) || !finite(x.open)) return null;
    buffers.push({ code: clip(x.code, 12), name: clip(x.name, 80), pcs: x.pcs, containers: x.containers, open: x.open });
  }
  return { stages: (o.stages as string[]).map((s) => clip(s, 80)), buffers };
}

export function settingsOfHeader(r: SpRow | null, fallbackName: string): Settings {
  const premise = r ? text(r, "Premissa") : "";
  const hours = r ? numberOf(r, "HorasDia") : null;
  const umax = r ? numberOf(r, "UtilMax") : null;
  const fc = r ? numberOf(r, "TrocaHoras") : null;
  const sh = r ? numberOf(r, "SegurancaHoras") : null;
  const du = r ? text(r, "DemandaUnidade") : "";
  const dw = r ? numberOf(r, "DiasSemana") : null;
  return {
    name: (r ? text(r, "Title") : "") || fallbackName,
    premise: (PREMISES as string[]).includes(premise) ? (premise as Premise) : "planilha",
    hoursPerDay: hours != null && hours > 0 && hours <= 24 ? hours : 22.5,
    maxUtil: umax != null && umax > 0 && umax <= 1 ? umax : 0.85,
    fixedCycleH: fc != null && fc > 0 ? fc : null,
    safetyH: sh != null && sh > 0 ? sh : null,
    demandUnit: du === "semana" ? "semana" : "dia",
    daysPerWeek: dw != null && dw > 0 && dw <= 7 ? dw : 5,
    campaignModel: (r ? text(r, "CampanhaModelo") : "") || null,
    campaignQty: (r ? numberOf(r, "CampanhaQtd") : null) || null,
  };
}

export function metaOfHeader(r: SpRow | null): Meta {
  return {
    planta: r ? text(r, "Planta") : "",
    celula: r ? text(r, "Celula") : "",
    descricao: r ? text(r, "Descricao") : "",
    anotacoes: r ? text(r, "Anotacoes") : "",
    status: (r ? text(r, "Status") : "") || "rascunho",
  };
}

export function headerFromRow(r: SpRow): HeaderInfo | null {
  if (typeof r.ID !== "number") return null;
  const key = text(r, "Chave");
  if (!isScenarioKey(key)) return null;
  const editor = r.Editor;
  const editorName =
    typeof editor === "object" && editor !== null && typeof (editor as Record<string, unknown>).DisplayName === "string"
      ? ((editor as Record<string, unknown>).DisplayName as string).trim() || null
      : null;
  const modified = typeof r.Modified === "string" && !Number.isNaN(Date.parse(r.Modified)) ? r.Modified : null;
  return {
    id: r.ID,
    key,
    settings: settingsOfHeader(r, "Dimensionamento"),
    meta: metaOfHeader(r),
    summary: {
      totalPcs: numberOf(r, "TotalPecas"),
      containers: numberOf(r, "TotalContenedores"),
      peakPcs: numberOf(r, "PicoPecas"),
      cycleH: numberOf(r, "CicloHoras"),
      bottleneck: text(r, "Gargalo"),
      models: numberOf(r, "NumModelos"),
      machines: numberOf(r, "NumMaquinas"),
      highAlerts: numberOf(r, "AlertasAlta"),
      flow: parseFlow(text(r, "ResumoFluxo")),
    },
    modified,
    editor: editorName,
  };
}

export function summarize(sc: Scenario, fa: FlowAnalysis, recs: Recommendation[]): Summary {
  const flow: FlowSummary = {
    stages: sc.stages.map((s) => s.name.trim() || "Etapa"),
    buffers: sc.buffers.map((bf, i) => {
      const sm = fa.supermarkets.find((x) => x.boundary === i);
      return {
        code: bf.code.trim(),
        name: bf.name.trim(),
        pcs: sm ? Math.round(sm.capacityPcs) : 0,
        containers: sm?.containers ?? 0,
        open: sm?.open ?? 0,
      };
    }),
  };
  const driver = fa.driver.kind === "nenhum" || fa.driver.kind === "fixo" ? undefined : fa.machines[fa.driver.machineId];
  return {
    totalPcs: Math.round(fa.totals.capacityPcs),
    containers: fa.totals.containers,
    peakPcs: Math.ceil(fa.totals.startPcs - 1e-6),
    cycleH: fa.cycleH > 0 ? Math.round(fa.cycleH * 100) / 100 : null,
    bottleneck: fa.driver.kind === "fixo" ? "Regra de troca" : (driver?.name ?? ""),
    models: sc.models.filter((m) => m.active).length,
    machines: sc.machines.length,
    highAlerts: recs.filter((r) => r.priority === "alta").length,
    flow,
  };
}

export function headerFields(key: string, sc: Scenario, meta: Meta, s: Summary): Fields {
  return {
    Title: clip(sc.name.trim() || "Dimensionamento", 255),
    Chave: key,
    Planta: clip(meta.planta.trim(), 255),
    Celula: clip(meta.celula.trim(), 255),
    Descricao: meta.descricao.replace(/\r\n/g, "\n").trim(),
    Anotacoes: meta.anotacoes.replace(/\r\n/g, "\n").trim(),
    Status: meta.status || "rascunho",
    Premissa: sc.premise,
    HorasDia: sc.hoursPerDay,
    UtilMax: sc.maxUtil,
    TrocaHoras: sc.fixedCycleH ?? null,
    SegurancaHoras: sc.safetyH ?? null,
    DemandaUnidade: sc.demandUnit ?? "dia",
    DiasSemana: sc.daysPerWeek ?? 5,
    CampanhaModelo: sc.campaignModel ?? null,
    CampanhaQtd: sc.campaignQty ?? null,
    TotalPecas: s.totalPcs,
    TotalContenedores: s.containers,
    PicoPecas: s.peakPcs,
    CicloHoras: s.cycleH,
    Gargalo: clip(s.bottleneck, 255),
    NumModelos: s.models,
    NumMaquinas: s.machines,
    AlertasAlta: s.highAlerts,
    ResumoFluxo: s.flow ? JSON.stringify(s.flow) : "",
  };
}

export function headerChangeCount(h: HeaderSnapshot | null, target: Fields): number {
  if (!h) return 1;
  return HEADER_FIELDS.some((f) => !same(f, h.fields[f], target[f])) ? 1 : 0;
}

// ---------- listas -> cenário ----------
export function scenarioFromRows(rows: ListRows, settings: Settings): Scenario {
  const byOrder = (a: SpRow, b: SpRow) =>
    (numberOf(a, "Ordem") ?? 1e9) - (numberOf(b, "Ordem") ?? 1e9) || (a.ID ?? 0) - (b.ID ?? 0);
  const unique = (list: ListKey) => {
    const seen = new Set<string>();
    return [...rows[list]].sort(byOrder).filter((r) => {
      const k = rowKey(list, r);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const etapas = unique("etapas");
  const stages = etapas.map((r) => ({ id: rowKey("etapas", r), name: text(r, "Title") || "Etapa" }));
  const buffers = etapas.slice(1).map((r, i) => ({
    code: text(r, "CodigoBuffer") || String.fromCharCode(65 + Math.min(25, i)),
    name: text(r, "NomeBuffer") || `Antes ${stages[i + 1].name}`,
  }));
  const models = unique("modelos").map((r) => ({
    id: rowKey("modelos", r),
    name: text(r, "Title") || "Família",
    active: boolOf(r, "Ativo") ?? true,
    kind: boolOf(r, "Continuo") ? ("continuo" as const) : ("campanha" as const),
    campaign: Math.max(0, numberOf(r, "Campanha") ?? 0),
    demandPerDay: numberOf(r, "DemandaDia"),
  }));
  const machines = unique("maquinas").map((r) => ({
    id: rowKey("maquinas", r),
    name: text(r, "Title") || "Máquina",
    oee: numberOf(r, "OEE") ?? 0.85,
    setupMin: Math.max(0, numberOf(r, "SetupPadrao") ?? 0),
    lotsPerCycle: Math.max(1, Math.round(numberOf(r, "LotesPorCiclo") ?? 1)),
    stations: Math.min(8, Math.max(1, Math.round(numberOf(r, "Estacoes") ?? 1))),
    extraHours: Math.min(24, Math.max(0, numberOf(r, "HorasExtras") ?? 0)),
    ct: {} as Record<string, number | null>,
    setupOverrides: {} as Record<string, number>,
    note: text(r, "Observacao") || undefined,
  }));
  const machineById = new Map(machines.map((k) => [k.id, k]));
  for (const r of rows.tempos) {
    const k = machineById.get(text(r, "ChaveMaquina"));
    const ct = numberOf(r, "CT");
    if (k && ct != null && ct > 0) k.ct[text(r, "ChaveModelo")] = ct;
  }
  for (const r of rows.setups) {
    const k = machineById.get(text(r, "ChaveMaquina"));
    const v = numberOf(r, "Minutos");
    const from = text(r, "De");
    const to = text(r, "Para");
    if (k && v != null && from && to && from !== to) k.setupOverrides[`${from}>${to}`] = Math.max(0, v);
  }
  const stageIndex = new Map(stages.map((s, i) => [s.id, i]));
  const routes: Scenario["routes"] = {};
  const multiples: Scenario["multiples"] = {};
  for (const m of models) {
    routes[m.id] = stages.map(() => null);
    multiples[m.id] = buffers.map(() => null);
  }
  for (const r of rows.fluxo) {
    const m = text(r, "ChaveModelo");
    const s = stageIndex.get(text(r, "ChaveEtapa"));
    if (!routes[m] || s == null) continue;
    const mid = text(r, "ChaveMaquina");
    routes[m][s] = mid && machineById.has(mid) ? mid : null;
    if (s > 0) multiples[m][s - 1] = numberOf(r, "PecasContenedor");
  }
  return { ...settings, stages, buffers, models, machines, routes, multiples };
}

// ---------- cenário -> listas ----------
export function scenarioToRows(sc: Scenario, key = ""): Record<ListKey, Map<string, Fields>> {
  const out = {} as Record<ListKey, Map<string, Fields>>;
  for (const k of LIST_KEYS) out[k] = new Map();
  const modelName = new Map(sc.models.map((m) => [m.id, m.name]));
  sc.stages.forEach((st, i) =>
    out.etapas.set(st.id, {
      Title: st.name.trim() || "Etapa",
      ChaveDimensionamento: key,
      Chave: st.id,
      Ordem: i,
      CodigoBuffer: i > 0 ? (sc.buffers[i - 1]?.code ?? "").trim() : "",
      NomeBuffer: i > 0 ? (sc.buffers[i - 1]?.name ?? "").trim() : "",
    }),
  );
  sc.models.forEach((m, i) =>
    out.modelos.set(m.id, {
      Title: m.name.trim() || "Família",
      ChaveDimensionamento: key,
      Chave: m.id,
      Ordem: i,
      Ativo: m.active,
      Continuo: m.kind === "continuo",
      Campanha: m.campaign,
      DemandaDia: m.demandPerDay != null && m.demandPerDay > 0 ? m.demandPerDay : null,
    }),
  );
  sc.machines.forEach((k, i) => {
    out.maquinas.set(k.id, {
      Title: k.name.trim() || "Máquina",
      ChaveDimensionamento: key,
      Chave: k.id,
      Ordem: i,
      OEE: k.oee,
      SetupPadrao: k.setupMin,
      LotesPorCiclo: k.lotsPerCycle,
      Estacoes: Math.min(8, Math.max(1, Math.round(k.stations ?? 1))),
      HorasExtras: Math.min(24, Math.max(0, k.extraHours ?? 0)),
      Observacao: (k.note ?? "").trim(),
    });
    for (const m of sc.models) {
      const ct = k.ct[m.id];
      if (ct != null && ct > 0)
        out.tempos.set(`${k.id}|${m.id}`, {
          Title: `${k.name} · ${m.name}`,
          ChaveDimensionamento: key,
          ChaveMaquina: k.id,
          ChaveModelo: m.id,
          CT: ct,
        });
    }
    for (const [pair, v] of Object.entries(k.setupOverrides)) {
      const [from, to] = pair.split(">");
      if (!from || !to || !modelName.has(from) || !modelName.has(to)) continue;
      out.setups.set(`${k.id}|${from}|${to}`, {
        Title: `${k.name} · ${modelName.get(from)} → ${modelName.get(to)}`,
        ChaveDimensionamento: key,
        ChaveMaquina: k.id,
        De: from,
        Para: to,
        Minutos: v,
      });
    }
  });
  for (const m of sc.models) {
    sc.stages.forEach((st, s) =>
      out.fluxo.set(`${m.id}|${st.id}`, {
        Title: `${m.name} · ${st.name}`,
        ChaveDimensionamento: key,
        ChaveModelo: m.id,
        ChaveEtapa: st.id,
        ChaveMaquina: sc.routes[m.id]?.[s] ?? "",
        PecasContenedor: s > 0 ? (sc.multiples[m.id]?.[s - 1] ?? null) : null,
      }),
    );
  }
  return out;
}

// Chave de comparação do estado editável (dados + parâmetros + identificação).
export function stateKey(sc: Scenario, meta: Meta): string {
  const rows = scenarioToRows(sc);
  return JSON.stringify([
    LIST_KEYS.map((k) => [...rows[k].entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    sc.name.trim(),
    sc.premise,
    sc.hoursPerDay,
    sc.maxUtil,
    sc.fixedCycleH ?? null,
    sc.safetyH ?? null,
    sc.demandUnit ?? "dia",
    sc.daysPerWeek ?? 5,
    sc.campaignModel ?? null,
    sc.campaignQty ?? null,
    meta.planta.trim(),
    meta.celula.trim(),
    meta.descricao.replace(/\r\n/g, "\n").trim(),
    meta.anotacoes.replace(/\r\n/g, "\n").trim(),
    meta.status || "rascunho",
  ]);
}

// ---------- gravação por diferença ----------
export type SaveReport = {
  created: number;
  updated: number;
  deleted: number;
  failed: number;
  mismatched: number;
  unconfirmed: number;
  headerCreated: boolean;
  headerFailed: boolean;
};

type Outcome = "created" | "updated" | "deleted" | "failed" | "mismatched" | "unconfirmed";

function verifyWrite(list: string, sent: Fields, data: unknown): "ok" | "mismatched" | "unconfirmed" {
  if (typeof data !== "object" || data === null) return "unconfirmed";
  const read = data as Record<string, unknown>;
  const problems: { field: string; kind: "dropped" | "changed" }[] = [];
  for (const [field, value] of Object.entries(sent)) {
    const back = normalize(field, read[field]);
    if (same(field, value, back)) continue;
    problems.push({ field, kind: back === null || back === "" ? "dropped" : "changed" });
  }
  if (problems.length) {
    console.error("sharepoint write mismatch", { list, problems });
    return "mismatched";
  }
  return "ok";
}

const withoutNulls = (fields: Fields): Fields => {
  const payload: Fields = {};
  for (const [f, v] of Object.entries(fields)) if (v !== null) payload[f] = v;
  return payload;
};

async function runOps(
  ops: (() => Promise<Outcome>)[],
  report: SaveReport,
  onProgress?: (done: number, total: number) => void,
  offset = 0,
  total = ops.length,
) {
  let next = 0;
  let done = offset;
  const worker = async () => {
    while (next < ops.length) {
      const op = ops[next++];
      const outcome = await op();
      report[outcome]++;
      done++;
      onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, ops.length) }, worker));
}

function createOp(a: Adapter, label: string, fields: Fields): () => Promise<Outcome> {
  const payload = withoutNulls(fields);
  return async () => {
    try {
      const r = await a.create(payload);
      if (!r.success) {
        logConnectorFailure(`${a.op}.create`, "table", r.error);
        return "failed";
      }
      const v = verifyWrite(label, payload, r.data);
      return v === "ok" ? "created" : v;
    } catch (e) {
      logConnectorFailure(`${a.op}.create`, "table", e);
      return "failed";
    }
  };
}

function updateOp(a: Adapter, label: string, id: number, changed: Fields): () => Promise<Outcome> {
  return async () => {
    try {
      const r = await a.update(String(id), changed);
      if (!r.success) {
        logConnectorFailure(`${a.op}.update`, "table", r.error);
        return "failed";
      }
      const v = verifyWrite(label, changed, r.data);
      return v === "ok" ? "updated" : v;
    } catch (e) {
      logConnectorFailure(`${a.op}.update`, "table", e);
      return "failed";
    }
  };
}

function deleteOp(a: Adapter, id: number): () => Promise<Outcome> {
  return async () => {
    try {
      await a.remove(String(id));
      return "deleted";
    } catch (e) {
      logConnectorFailure(`${a.op}.delete`, "table", e);
      return "failed";
    }
  };
}

function rowOps(sc: Scenario, key: string, snapshot: Snapshot): (() => Promise<Outcome>)[] {
  const target = scenarioToRows(sc, key);
  const ops: (() => Promise<Outcome>)[] = [];
  for (const list of LIST_KEYS) {
    const a = ADAPTERS[list];
    const snap = snapshot[list];
    for (const [k, fields] of target[list]) {
      const existing = snap.get(k)?.[0];
      if (!existing) {
        ops.push(createOp(a, list, fields));
      } else {
        const changed: Fields = {};
        for (const f of LIST_FIELDS[list]) if (!same(f, existing.fields[f], fields[f])) changed[f] = fields[f] ?? null;
        if (Object.keys(changed).length) ops.push(updateOp(a, list, existing.id, changed));
      }
    }
    for (const [k, entries] of snap) {
      const keep = target[list].has(k) ? 1 : 0;
      for (const entry of entries.slice(keep)) ops.push(deleteOp(a, entry.id));
    }
  }
  return ops;
}

export async function saveDimensionamento(
  input: {
    key: string;
    sc: Scenario;
    meta: Meta;
    summary: Summary;
    snapshot: Snapshot;
    header: HeaderSnapshot | null;
  },
  onProgress?: (done: number, total: number) => void,
): Promise<SaveReport> {
  const report: SaveReport = {
    created: 0,
    updated: 0,
    deleted: 0,
    failed: 0,
    mismatched: 0,
    unconfirmed: 0,
    headerCreated: false,
    headerFailed: false,
  };
  const target = headerFields(input.key, input.sc, input.meta, input.summary);
  const ops = rowOps(input.sc, input.key, input.snapshot);

  if (!input.header) {
    // dimensionamento novo: o cabeçalho vem primeiro, para nunca existir linha sem dimensionamento na lista.
    const total = ops.length + 1;
    onProgress?.(0, total);
    const outcome = await createOp(HEADER, "dimensionamentos", target)();
    onProgress?.(1, total);
    if (outcome === "failed") {
      report.headerFailed = true;
      report.failed++;
      return report;
    }
    report.headerCreated = true;
    report[outcome]++;
    await runOps(ops, report, onProgress, 1, total);
    return report;
  }

  const changed: Fields = {};
  for (const f of HEADER_FIELDS) if (!same(f, input.header.fields[f], target[f])) changed[f] = target[f] ?? null;
  // o cabeçalho é sempre tocado quando há gravação, para "atualizado em/por" refletir o último salvamento.
  if (!Object.keys(changed).length && ops.length) changed.Title = target.Title;
  if (Object.keys(changed).length) ops.push(updateOp(HEADER, "dimensionamentos", input.header.id, changed));
  onProgress?.(0, ops.length);
  await runOps(ops, report, onProgress);
  return report;
}

export function countChanges(sc: Scenario, key: string, snapshot: Snapshot): number {
  const target = scenarioToRows(sc, key);
  let n = 0;
  for (const list of LIST_KEYS) {
    const snap = snapshot[list];
    for (const [k, fields] of target[list]) {
      const existing = snap.get(k)?.[0];
      if (!existing) n++;
      else if (LIST_FIELDS[list].some((f) => !same(f, existing.fields[f], fields[f]))) n++;
    }
    for (const [k, entries] of snap) n += entries.length - (target[list].has(k) ? 1 : 0);
  }
  return n;
}

// ---------- exclusão de um dimensionamento ----------
export type DeleteReport = { deleted: number; failed: number; remaining: number; headerDeleted: boolean };

export async function deleteDimensionamento(
  h: { id: number; key: string },
  onProgress?: (done: number, total: number) => void,
): Promise<DeleteReport> {
  const rows = await fetchScenarioRows(h.key);
  const ops: (() => Promise<Outcome>)[] = [];
  for (const list of LIST_KEYS)
    for (const r of rows[list]) if (typeof r.ID === "number") ops.push(deleteOp(ADAPTERS[list], r.ID));
  const report: SaveReport = {
    created: 0,
    updated: 0,
    deleted: 0,
    failed: 0,
    mismatched: 0,
    unconfirmed: 0,
    headerCreated: false,
    headerFailed: false,
  };
  const total = ops.length + 1;
  onProgress?.(0, total);
  await runOps(ops, report, onProgress, 0, total);
  // o conector não devolve o resultado da exclusão: confere relendo o que sobrou.
  const after = await Promise.all(LIST_KEYS.map((k) => fetchListPage(k, h.key)));
  const remaining = after.reduce((s, p) => s + p.rows.length, 0);
  let headerDeleted = false;
  if (remaining === 0) {
    const outcome = await deleteOp(HEADER, h.id)();
    if (outcome === "deleted") headerDeleted = (await fetchHeaderRow(h.key)) === null;
  }
  onProgress?.(total, total);
  return { deleted: report.deleted, failed: report.failed, remaining, headerDeleted };
}

// ---------- rascunho de um dimensionamento novo (estado da navegação) ----------
export type DraftOrigin = { kind: "vazio" } | { kind: "exemplo" } | { kind: "copia"; key: string; name: string };
export type DraftState = { key: string; name: string; meta: Meta; origin: DraftOrigin };

const str = (v: unknown, n: number) => (typeof v === "string" ? clip(v, n) : "");

export function parseDraftState(v: unknown): DraftState | null {
  if (typeof v !== "object" || v === null) return null;
  const d = (v as Record<string, unknown>).rascunho;
  if (typeof d !== "object" || d === null) return null;
  const o = d as Record<string, unknown>;
  if (!isScenarioKey(o.key)) return null;
  const name = str(o.name, 120).trim();
  if (!name) return null;
  const m = typeof o.meta === "object" && o.meta !== null ? (o.meta as Record<string, unknown>) : {};
  const meta: Meta = { planta: str(m.planta, 120), celula: str(m.celula, 120), descricao: str(m.descricao, 2000), anotacoes: str(m.anotacoes, 20000), status: str(m.status, 20) || "rascunho" };
  const g = typeof o.origin === "object" && o.origin !== null ? (o.origin as Record<string, unknown>) : {};
  let origin: DraftOrigin;
  if (g.kind === "exemplo") origin = { kind: "exemplo" };
  else if (g.kind === "copia" && isScenarioKey(g.key)) origin = { kind: "copia", key: g.key, name: str(g.name, 255) };
  else origin = { kind: "vazio" };
  return { key: o.key, name, meta, origin };
}

export function emptyScenario(settings: Settings): Scenario {
  return { ...settings, stages: [], buffers: [], models: [], machines: [], routes: {}, multiples: {} };
}
