// Revisões do Yamazumi/WCT: nova revisão a partir de um cenário (ex.: um aprovado que será melhorado num workshop),
// agrupamento por linhagem e comparação "antes × depois". Funções puras; usa só os campos Revisao/Linhagem que já existem.
import { analyzeScenario, safeSeconds, stackBlocks, type ActivityType, type ValueCategory, type WorkElement, type YamazumiData } from "./yamazumi-domain";
import type { YScenario } from "./yamazumi-store";

export const lineageOf = (s: Pick<YScenario, "lineage" | "key">) => s.lineage || s.key;

/** Outras revisões da mesma linhagem, da mais nova para a mais antiga. */
export function siblings(list: YScenario[], s: Pick<YScenario, "lineage" | "key">): YScenario[] {
  return list.filter((x) => lineageOf(x) === lineageOf(s) && x.key !== s.key).sort((a, b) => b.revision - a.revision);
}

/** Revisão com a qual comparar por padrão: a imediatamente anterior à atual (ou a mais nova, se esta for a primeira). */
export function defaultBase(others: YScenario[], revision: number): YScenario | null {
  return others.find((o) => o.revision < revision) ?? others[0] ?? null;
}

export function nextRevision(list: YScenario[], s: Pick<YScenario, "lineage" | "key" | "revision">): number {
  return Math.max(s.revision, ...siblings(list, s).map((x) => x.revision)) + 1;
}

/** Nova revisão em rascunho: copia os dados (mantendo os ids de operadores e elementos, para a comparação achar cada elemento). A nota da revisão não passa para a nova. */
export function makeRevision(src: YScenario, list: YScenario[], key: string, by: string, data: YamazumiData = src.data): YScenario {
  const copy = structuredClone(data);
  delete copy.note;
  return {
    ...src,
    id: undefined,
    key,
    status: "rascunho",
    revision: nextRevision(list, src),
    lineage: lineageOf(src),
    data: copy,
    ctSeconds: null,
    efficiency: null,
    modifiedBy: by,
    modified: "",
  };
}

/** Cenário novo e independente a partir de outro (Rev. 1, rascunho, linhagem própria). Operadores e elementos ganham ids novos. */
export function makeCopy(src: YScenario, key: string, by: string, over: { name: string; cell: string; description?: string }, newId: () => string): YScenario {
  const data = structuredClone(src.data);
  delete data.note;
  const opIds = new Map<string, string>();
  data.operators = data.operators.map((o) => {
    const id = newId();
    opIds.set(o.id, id);
    return { ...o, id };
  });
  data.elements = data.elements.map((e) => ({ ...e, id: newId(), operatorId: opIds.get(e.operatorId) ?? e.operatorId }));
  return {
    ...src,
    id: undefined,
    key,
    name: over.name,
    cell: over.cell,
    line: "",
    description: over.description ?? src.description,
    status: "rascunho",
    revision: 1,
    lineage: key,
    data,
    ctSeconds: null,
    efficiency: null,
    modifiedBy: by,
    modified: "",
  };
}

/** Agrupa por linhagem; dentro de cada grupo a revisão mais nova vem primeiro. Grupos pelo nome da revisão mais nova. */
export function groupRevisions(list: YScenario[]): YScenario[][] {
  const by = new Map<string, YScenario[]>();
  for (const s of list) {
    const k = lineageOf(s);
    by.set(k, [...(by.get(k) ?? []), s]);
  }
  return [...by.values()].map((g) => g.sort((a, b) => b.revision - a.revision)).sort((a, b) => a[0].name.localeCompare(b[0].name));
}

// ---------- comparação ----------
export interface CompareSide {
  data: YamazumiData;
  targetCt: number | null;
}
export type MetricId = "ct" | "efficiency" | "content" | "va" | "operators" | "minOperators";
export interface MetricRow {
  id: MetricId;
  before: number | null;
  after: number | null;
  /** after − before; null se faltar um dos lados */
  delta: number | null;
  /** o que é melhor para esta métrica (null = só informativa) */
  better: "lower" | "higher" | null;
}
export interface OperatorCompare {
  id: string;
  label: string;
  before: number | null;
  after: number | null;
}
export interface FieldChange {
  field: "Operator" | "Time" | "Name" | "Type" | "Category" | "Machine";
  from: string;
  to: string;
  /** modelo, quando o tempo muda só em alguns */
  model?: string;
}
export interface ElementChange {
  id: string;
  name: string;
  kind: "added" | "removed" | "changed";
  /** operador (depois, ou antes se foi removido) */
  operator: string;
  changes: FieldChange[];
}
/** Segundos de trabalho do operador por categoria de valor (a máquina fica de fora, como no gráfico Yamazumi). */
export type ValueMix = Record<ValueCategory, number>;
export interface Comparison {
  metrics: MetricRow[];
  operators: OperatorCompare[];
  changes: ElementChange[];
  /** composição VA / NNVA / NVA antes e depois */
  mix: { before: ValueMix; after: ValueMix };
  /** nada mudou (nem métricas, nem elementos) */
  same: boolean;
}

interface Summary {
  ct: number | null;
  efficiency: number | null;
  content: number | null;
  va: number | null;
  operators: number;
  minOperators: number | null;
  cycles: Map<string, number>;
  mix: ValueMix;
}
function summarize(side: CompareSide): Summary {
  const r = analyzeScenario(side.data, side.targetCt);
  const v = r.ct ? r.views[r.ct.viewIndex] : null;
  const cycles = new Map<string, number>();
  if (v) for (const c of v.analysis.cycles) cycles.set(c.operatorId, c.total);
  const mix: ValueMix = { VA: 0, NNVA: 0, NVA: 0 };
  if (v) for (const o of side.data.operators) for (const b of stackBlocks(v.elements, o.id, false)) mix[b.valueCategory] += b.seconds;
  return {
    mix,
    ct: r.ct?.ctSeconds ?? null,
    efficiency: v?.analysis.efficiency ?? null,
    content: v ? v.analysis.totalContent : null,
    va: v?.analysis.valueAddedShare ?? null,
    operators: side.data.operators.length,
    minOperators: v?.analysis.reduction?.minOperators ?? null,
    cycles,
  };
}

const ACT: Record<ActivityType, string> = { MANUAL: "Manual", MACHINE: "Machine", WALK: "Walk", WAIT: "Wait" };
const sec = (n: number) => `${n.toFixed(1)} s`;
const round1 = (n: number) => Math.round(n * 10) / 10;

function diffElement(b: WorkElement, a: WorkElement, opB: (id: string) => string, opA: (id: string) => string, models: string[]): FieldChange[] {
  const out: FieldChange[] = [];
  if (b.operatorId !== a.operatorId) out.push({ field: "Operator", from: opB(b.operatorId), to: opA(a.operatorId) });
  for (const m of models) {
    const x = round1(safeSeconds(b.times[m]));
    const y = round1(safeSeconds(a.times[m]));
    if (x !== y) out.push({ field: "Time", from: sec(x), to: sec(y), model: models.length > 1 ? m : undefined });
  }
  if (b.name.trim() !== a.name.trim()) out.push({ field: "Name", from: b.name.trim(), to: a.name.trim() });
  if (b.activityType !== a.activityType) out.push({ field: "Type", from: ACT[b.activityType], to: ACT[a.activityType] });
  if (b.valueCategory !== a.valueCategory) out.push({ field: "Category", from: b.valueCategory as ValueCategory, to: a.valueCategory as ValueCategory });
  const mb = (b.machine ?? "").trim();
  const ma = (a.machine ?? "").trim();
  if (mb !== ma) out.push({ field: "Machine", from: mb || "—", to: ma || "—" });
  return out;
}

export interface RevisionPoint {
  key: string;
  revision: number;
  status: YScenario["status"];
  ct: number | null;
  efficiency: number | null;
  /** é a versão que está na tela (inclui o que ainda não foi salvo) */
  current: boolean;
}
/** CT e eficiência de cada revisão da linhagem, da mais antiga para a mais nova; a revisão aberta entra com os dados da tela. */
export function revisionSeries(list: YScenario[], current: YScenario): RevisionPoint[] {
  const point = (s: YScenario, isCurrent: boolean): RevisionPoint => {
    const x = summarize({ data: s.data, targetCt: s.targetCt });
    return { key: s.key, revision: s.revision, status: s.status, ct: x.ct, efficiency: x.efficiency, current: isCurrent };
  };
  return [...siblings(list, current).map((s) => point(s, false)), point(current, true)].sort((a, b) => a.revision - b.revision);
}

/** Elementos que mudaram de operador: id → rótulo do operador de origem. */
export function movedFrom(c: Comparison): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of c.changes) {
    const op = e.changes.find((x) => x.field === "Operator");
    if (op) m.set(e.id, op.from);
  }
  return m;
}
/** Elementos que mudaram de operador: id → rótulo do operador de destino. */
export function movedTo(c: Comparison): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of c.changes) {
    const op = e.changes.find((x) => x.field === "Operator");
    if (op) m.set(e.id, op.to);
  }
  return m;
}

export interface ChangeCounts {
  moved: number;
  retimed: number;
  /** só nome, tipo, categoria ou máquina */
  edited: number;
  added: number;
  removed: number;
  /** elementos distintos que mudaram */
  total: number;
}
/** Quantos elementos mudaram e de que jeito (um elemento movido e com tempo novo conta nas duas colunas). */
export function changeCounts(c: Comparison): ChangeCounts {
  const n: ChangeCounts = { moved: 0, retimed: 0, edited: 0, added: 0, removed: 0, total: c.changes.length };
  for (const e of c.changes) {
    if (e.kind === "added") n.added++;
    else if (e.kind === "removed") n.removed++;
    else {
      const f = e.changes.map((x) => x.field);
      const moved = f.includes("Operator");
      const retimed = f.includes("Time");
      if (moved) n.moved++;
      if (retimed) n.retimed++;
      if (!moved && !retimed) n.edited++;
    }
  }
  return n;
}

/** Compara duas versões do mesmo trabalho (antes → depois). Elementos e operadores são casados pelo id. */
export function compareData(before: CompareSide, after: CompareSide): Comparison {
  const sb = summarize(before);
  const sa = summarize(after);
  const row = (id: MetricId, b: number | null, a: number | null, better: MetricRow["better"]): MetricRow => ({ id, before: b, after: a, delta: b !== null && a !== null ? a - b : null, better });
  const metrics: MetricRow[] = [
    row("ct", sb.ct, sa.ct, "lower"),
    row("efficiency", sb.efficiency, sa.efficiency, "higher"),
    row("content", sb.content, sa.content, "lower"),
    row("va", sb.va, sa.va, "higher"),
    row("operators", sb.operators, sa.operators, "lower"),
    row("minOperators", sb.minOperators, sa.minOperators, null),
  ];

  const opIds: string[] = [];
  const label = new Map<string, string>();
  for (const o of before.data.operators) {
    opIds.push(o.id);
    label.set(o.id, o.label);
  }
  for (const o of after.data.operators) {
    if (!label.has(o.id)) opIds.push(o.id);
    label.set(o.id, o.label);
  }
  const operators: OperatorCompare[] = opIds.map((id) => ({ id, label: label.get(id) ?? "", before: sb.cycles.get(id) ?? null, after: sa.cycles.get(id) ?? null }));

  const labB = new Map(before.data.operators.map((o) => [o.id, o.label]));
  const labA = new Map(after.data.operators.map((o) => [o.id, o.label]));
  const opB = (id: string) => labB.get(id) ?? "—";
  const opA = (id: string) => labA.get(id) ?? "—";
  const models = [...new Set([...before.data.models.map((m) => m.model), ...after.data.models.map((m) => m.model)])];
  const byIdB = new Map(before.data.elements.map((e) => [e.id, e]));
  const byIdA = new Map(after.data.elements.map((e) => [e.id, e]));
  const changes: ElementChange[] = [];
  for (const e of after.data.elements) {
    const old = byIdB.get(e.id);
    if (!old) changes.push({ id: e.id, name: e.name, kind: "added", operator: opA(e.operatorId), changes: [] });
    else {
      const ch = diffElement(old, e, opB, opA, models);
      if (ch.length) changes.push({ id: e.id, name: e.name, kind: "changed", operator: opA(e.operatorId), changes: ch });
    }
  }
  for (const e of before.data.elements) if (!byIdA.has(e.id)) changes.push({ id: e.id, name: e.name, kind: "removed", operator: opB(e.operatorId), changes: [] });

  const sameMetrics = metrics.every((m) => m.delta === null || Math.abs(m.delta) < 1e-9);
  const sameTarget = (before.targetCt ?? null) === (after.targetCt ?? null);
  return { metrics, operators, changes, mix: { before: sb.mix, after: sa.mix }, same: sameMetrics && sameTarget && changes.length === 0 };
}
