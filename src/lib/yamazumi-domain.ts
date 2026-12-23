// Yamazumi — regras de cálculo (portadas do protótipo, funções puras e testadas).
export type ValueCategory = "VA" | "NNVA" | "NVA";
export type ActivityType = "MANUAL" | "MACHINE" | "WALK" | "WAIT";
export type ModelMode = "SINGLE" | "OVERLAY" | "WEIGHTED_MIX";
export const VALUE_CATEGORIES: ValueCategory[] = ["VA", "NNVA", "NVA"];
export const ACTIVITY_TYPES: ActivityType[] = ["MANUAL", "MACHINE", "WALK", "WAIT"];

export interface Operator {
  id: string;
  label: string;
}
export interface WorkElement {
  id: string;
  operatorId: string;
  name: string;
  valueCategory: ValueCategory;
  activityType: ActivityType;
  /** máquina/estação (opcional, do cadastro da planta); usada no WCT */
  machine?: string;
  /** nome de estação provisório (vindo da importação do Excel): ainda falta o usuário escolher a máquina certa */
  machinePending?: boolean;
  /** segundos por nome de modelo */
  times: Record<string, number>;
}
export interface ScenarioModel {
  model: string; // nome do modelo no dicionário da planta
  mixPercent: number;
}
export interface YamazumiData {
  modelMode: ModelMode;
  models: ScenarioModel[];
  operators: Operator[];
  elements: WorkElement[];
  /** motivo desta revisão (opcional, fica dentro do JSON do cenário) */
  note?: string;
}
export interface ViewElement {
  id: string;
  name: string;
  operatorId: string;
  valueCategory: ValueCategory;
  activityType: ActivityType;
  machine?: string;
  seconds: number;
}
export interface Cycle {
  operatorId: string;
  VA: number;
  NVA: number;
  NNVA: number;
  total: number;
  machine: number;
}

export const safeSeconds = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Ciclo de um operador: soma de tudo que não é MACHINE; MACHINE fica à parte. */
export function operatorCycle(elements: ViewElement[], operatorId: string): Cycle {
  const r: Cycle = { operatorId, VA: 0, NVA: 0, NNVA: 0, total: 0, machine: 0 };
  for (const e of elements) {
    if (e.operatorId !== operatorId) continue;
    const s = safeSeconds(e.seconds);
    if (e.activityType === "MACHINE") {
      r.machine += s;
      continue;
    }
    if (!VALUE_CATEGORIES.includes(e.valueCategory)) continue;
    r[e.valueCategory] += s;
    r.total += s;
  }
  return r;
}

export interface Analysis {
  cycles: Cycle[];
  bottleneck: { ctSeconds: number; operatorId: string; index: number } | null;
  totalContent: number;
  operatorCount: number;
  efficiency: number | null;
  loss: number | null;
  valueAddedShare: number | null;
  reduction: { minOperators: number; opportunity: number; meetsTarget: boolean } | null;
}

export function analyze(operators: Operator[], elements: ViewElement[], targetCt: number | null): Analysis {
  const cycles = operators.map((o) => operatorCycle(elements, o.id));
  let bn: Analysis["bottleneck"] = null;
  cycles.forEach((c, i) => {
    if (!bn || c.total > bn.ctSeconds) bn = { ctSeconds: c.total, operatorId: c.operatorId, index: i };
  });
  const total = cycles.reduce((s, c) => s + c.total, 0);
  const n = operators.length;
  const ct = bn ? (bn as { ctSeconds: number }).ctSeconds : 0;
  const efficiency = n * ct > 0 ? total / (n * ct) : null;
  const va = cycles.reduce((s, c) => s + c.VA, 0);
  const reduction =
    targetCt && targetCt > 0
      ? (() => {
          const minOperators = Math.ceil(total / targetCt - 1e-9);
          return { minOperators, opportunity: Math.max(0, n - minOperators), meetsTarget: ct <= targetCt + 1e-9 };
        })()
      : null;
  return {
    cycles,
    bottleneck: bn,
    totalContent: total,
    operatorCount: n,
    efficiency,
    loss: efficiency == null ? null : 1 - efficiency,
    valueAddedShare: total > 0 ? va / total : null,
    reduction,
  };
}

export const timeFor = (e: WorkElement, model: string) => safeSeconds(e.times[model]);
export const weightedSeconds = (e: WorkElement, models: ScenarioModel[]) =>
  models.reduce((s, m) => s + safeSeconds(m.mixPercent) * timeFor(e, m.model), 0) / 100;
export function mixIsValid(models: ScenarioModel[]) {
  if (!models.length) return false;
  let sum = 0;
  for (const m of models) {
    if (!(Number(m.mixPercent) >= 0)) return false;
    sum += Number(m.mixPercent);
  }
  return Math.abs(sum - 100) < 1e-6;
}
export type Problem = "SINGLE_NEEDS_ONE" | "NEEDS_TWO_OR_MORE" | "MIX_NOT_100" | null;
export function scenarioProblem(d: YamazumiData): Problem {
  const n = d.models.length;
  if (d.modelMode === "SINGLE") return n === 1 ? null : "SINGLE_NEEDS_ONE";
  if (n < 2) return "NEEDS_TWO_OR_MORE";
  if (d.modelMode === "WEIGHTED_MIX" && !mixIsValid(d.models)) return "MIX_NOT_100";
  return null;
}
export const PROBLEM_TEXT: Record<Exclude<Problem, null>, string> = {
  SINGLE_NEEDS_ONE: "Single family mode needs exactly one family.",
  NEEDS_TWO_OR_MORE: "Choose at least two families for this mode.",
  MIX_NOT_100: "The mix must add up to 100%.",
};

export interface View {
  key: string;
  label: string;
  elements: ViewElement[];
  analysis: Analysis;
}
export function analyzeScenario(d: YamazumiData, targetCt: number | null) {
  const problem = scenarioProblem(d);
  const toEls = (f: (e: WorkElement) => number): ViewElement[] =>
    d.elements.map((e) => ({ id: e.id, name: e.name, operatorId: e.operatorId, valueCategory: e.valueCategory, activityType: e.activityType, machine: e.machine, seconds: f(e) }));
  const raw = problem
    ? []
    : d.modelMode === "WEIGHTED_MIX"
      ? [{ key: "mix", label: "Weighted mix", elements: toEls((e) => weightedSeconds(e, d.models)) }]
      : d.models.map((m) => ({ key: m.model, label: m.model, elements: toEls((e) => timeFor(e, m.model)) }));
  const views: View[] = raw.map((v) => ({ ...v, analysis: analyze(d.operators, v.elements, targetCt) }));
  let ct: { ctSeconds: number; viewIndex: number } | null = null;
  views.forEach((v, i) => {
    const b = v.analysis.bottleneck;
    if (b && (!ct || b.ctSeconds > ct.ctSeconds)) ct = { ctSeconds: b.ctSeconds, viewIndex: i };
  });
  return { problem, views, ct: ct as { ctSeconds: number; viewIndex: number } | null };
}

export interface Block {
  id: string;
  name: string;
  valueCategory: ValueCategory;
  seconds: number;
  start: number;
  end: number;
}
/** Blocos de um operador, de baixo para cima. Sem MACHINE e sem tempo zero. */
export function stackBlocks(els: ViewElement[], operatorId: string, groupByCategory: boolean): Block[] {
  const order: ValueCategory[] = ["VA", "NNVA", "NVA"];
  const list = els
    .map((e, index) => ({ e, index }))
    .filter(({ e }) => e.operatorId === operatorId && e.activityType !== "MACHINE" && VALUE_CATEGORIES.includes(e.valueCategory) && safeSeconds(e.seconds) > 0);
  if (groupByCategory) list.sort((a, b) => order.indexOf(a.e.valueCategory) - order.indexOf(b.e.valueCategory) || a.index - b.index);
  let t = 0;
  return list.map(({ e }) => {
    const s = safeSeconds(e.seconds);
    const b = { id: e.id, name: e.name, valueCategory: e.valueCategory, seconds: s, start: t, end: t + s };
    t += s;
    return b;
  });
}
export const machineBlocks = (els: ViewElement[], operatorId: string) =>
  els.filter((e) => e.operatorId === operatorId && e.activityType === "MACHINE" && safeSeconds(e.seconds) > 0);

/** Move um elemento para outro operador/posição; devolve lista nova. */
export function moveElement<T extends { id: string; operatorId: string }>(elements: T[], elementId: string, targetOperatorId: string, beforeElementId?: string | null): T[] {
  const moving = elements.find((e) => e.id === elementId);
  if (!moving) return elements.slice();
  const moved = { ...moving, operatorId: targetOperatorId };
  const rest = elements.filter((e) => e.id !== elementId);
  let index = beforeElementId ? rest.findIndex((e) => e.id === beforeElementId) : -1;
  if (index === -1) {
    let last = -1;
    rest.forEach((e, i) => {
      if (e.operatorId === targetOperatorId) last = i;
    });
    index = last === -1 ? rest.length : last + 1;
  }
  rest.splice(index, 0, moved);
  return rest;
}

export const NOTE_MAX = 300;
export const uid = () => "x" + Math.random().toString(36).slice(2, 10);
export const emptyData = (): YamazumiData => ({
  modelMode: "SINGLE",
  models: [],
  operators: [1, 2, 3].map((n) => ({ id: uid(), label: `Op ${n}` })),
  elements: [],
});
export function parseData(s: unknown): YamazumiData {
  try {
    const d = JSON.parse(String(s ?? ""));
    if (d && Array.isArray(d.operators) && Array.isArray(d.elements) && Array.isArray(d.models)) {
      return {
        modelMode: (["SINGLE", "OVERLAY", "WEIGHTED_MIX"] as ModelMode[]).includes(d.modelMode) ? d.modelMode : "SINGLE",
        models: d.models.map((m: ScenarioModel) => ({ model: String(m.model ?? ""), mixPercent: Number(m.mixPercent) || 0 })),
        operators: d.operators.map((o: Operator) => ({ id: String(o.id), label: String(o.label ?? "") })),
        elements: d.elements.map((e: WorkElement) => ({
          id: String(e.id),
          operatorId: String(e.operatorId),
          name: String(e.name ?? ""),
          valueCategory: VALUE_CATEGORIES.includes(e.valueCategory) ? e.valueCategory : "VA",
          activityType: ACTIVITY_TYPES.includes(e.activityType) ? e.activityType : "MANUAL",
          ...(typeof e.machine === "string" && e.machine.trim() ? { machine: e.machine.trim() } : {}),
          ...(e.machinePending === true && typeof e.machine === "string" && e.machine.trim() ? { machinePending: true } : {}),
          times: Object.fromEntries(Object.entries(e.times ?? {}).map(([k, v]) => [k, Number(v) || 0])),
        })),
        ...(typeof d.note === "string" && d.note.trim() ? { note: d.note.trim().slice(0, NOTE_MAX) } : {}),
      };
    }
  } catch {
    /* dados inválidos: começa vazio */
  }
  return emptyData();
}

// ---------- Recomendações de melhoria ----------
export type RecTone = "critical" | "warning" | "info" | "ok";
export interface Recommendation {
  id: string;
  tone: RecTone;
  title: string;
  detail: string;
  move?: { elementId: string; elementName: string; fromLabel: string; toOperatorId: string; toLabel: string; newCt: number };
}
const KAIZEN: Record<ActivityType, string> = {
  WALK: "bring parts and tools to the point of use, shorten the path",
  WAIT: "synchronize with the machine, use auto-start or give the operator other work during the wait",
  MANUAL: "eliminate or simplify it: fixtures, poka-yoke, better part presentation",
  MACHINE: "reduce the machine time",
};
const r1 = (n: number) => `${Math.round(n * 10) / 10} s`;
const pc = (n: number) => `${Math.round(n * 100)}%`;

/** Sugestões calculadas a partir do cenário (todas as visões/modelos). */
export function recommend(d: YamazumiData, targetCt: number | null): Recommendation[] {
  const res = analyzeScenario(d, targetCt);
  if (res.problem || !res.ct || !res.views.length) return [];
  const view = res.views[res.ct.viewIndex];
  const a = view.analysis;
  if (a.totalContent <= 0) return [];
  const label = (id: string) => d.operators.find((o) => o.id === id)?.label ?? "?";
  const out: Recommendation[] = [];
  const ct = res.ct.ctSeconds;
  const T = targetCt && targetCt > 0 ? targetCt : null;
  const bn = a.bottleneck!;

  // 1. Melhor movimento de elemento a partir do gargalo
  let best: Recommendation["move"] | null = null;
  for (const e of view.elements) {
    if (e.operatorId !== bn.operatorId || e.activityType === "MACHINE" || safeSeconds(e.seconds) <= 0) continue;
    for (const o of d.operators) {
      if (o.id === bn.operatorId) continue;
      const after = analyzeScenario({ ...d, elements: moveElement(d.elements, e.id, o.id, null) }, targetCt).ct?.ctSeconds ?? ct;
      if (after < ct - 0.05 && (!best || after < best.newCt - 1e-9)) best = { elementId: e.id, elementName: e.name || "(no name)", fromLabel: label(bn.operatorId), toOperatorId: o.id, toLabel: label(o.id), newCt: after };
    }
  }

  if (T && ct > T + 1e-9) {
    const over = a.cycles.filter((c) => c.total > T + 1e-9).map((c) => label(c.operatorId));
    out.push({
      id: "target",
      tone: "critical",
      title: `Cycle time ${r1(ct)} is above the target ${r1(T)} (+${r1(ct - T)})`,
      detail: `Operators above the target: ${over.join(", ")}${res.views.length > 1 ? ` (family ${view.label})` : ""}. Move work to operators with slack or reduce the content of the bottleneck.`,
    });
  }
  if (best) {
    out.push({
      id: "move",
      tone: T && ct > T ? "critical" : "info",
      title: `Move "${best.elementName}" from ${best.fromLabel} to ${best.toLabel}`,
      detail: `The scenario CT goes from ${r1(ct)} to ${r1(best.newCt)}${T ? (best.newCt <= T + 1e-9 ? ", within the target" : `, still ${r1(best.newCt - T)} above the target`) : ""}.`,
      move: best,
    });
  }

  // 2. Número de operadores
  if (T && a.reduction) {
    const { minOperators } = a.reduction;
    const n = d.operators.length;
    if (minOperators < n)
      out.push({ id: "ops", tone: "info", title: `Theoretical minimum: ${minOperators} operator(s), today ${n}`, detail: `Work content ${r1(a.totalContent)} ÷ target ${r1(T)}. Rebalancing could free ${n - minOperators} operator(s); start with the operator with the least load.` });
    else if (minOperators > n)
      out.push({ id: "ops", tone: "critical", title: `${n} operator(s) cannot reach the target: minimum is ${minOperators}`, detail: `Work content ${r1(a.totalContent)} ÷ target ${r1(T)}. Add operator(s) or reduce ${r1(a.totalContent - n * T)} of work content.` });
  }

  // 3. Balanceamento
  if (a.efficiency != null && a.efficiency < 0.85 && d.operators.length > 1) {
    const slack = a.cycles.map((c) => ({ l: label(c.operatorId), s: bn.ctSeconds - c.total })).filter((x) => x.s > 0.05).sort((x, y) => y.s - x.s);
    out.push({ id: "balance", tone: "warning", title: `Balance efficiency ${pc(a.efficiency)} (below 85%)`, detail: `Slack per operator: ${slack.map((x) => `${x.l} ${r1(x.s)}`).join(", ")}. Level the loads so every operator is close to the bottleneck.` });
  }

  // 4. Desperdício
  const total = a.totalContent;
  const nva = a.cycles.reduce((s, c) => s + c.NVA, 0);
  const nnva = a.cycles.reduce((s, c) => s + c.NNVA, 0);
  if (nva / total > 0.05) {
    const top = view.elements.filter((e) => e.valueCategory === "NVA" && e.activityType !== "MACHINE" && safeSeconds(e.seconds) > 0).sort((x, y) => y.seconds - x.seconds).slice(0, 3);
    out.push({
      id: "nva",
      tone: nva / total > 0.15 ? "warning" : "info",
      title: `Non value added is ${pc(nva / total)} of the content (${r1(nva)})`,
      detail: `Kaizen candidates: ${top.map((e) => `"${e.name}" ${r1(e.seconds)} (${label(e.operatorId)}): ${KAIZEN[e.activityType]}`).join("; ")}.`,
    });
  }
  if (nnva / total > 0.25)
    out.push({ id: "nnva", tone: "info", title: `Necessary non value added is ${pc(nnva / total)}`, detail: "Review part presentation, kitting and tool handling to reduce the necessary support work." });

  // 5. Máquina
  for (const v of res.views) {
    for (const e of v.elements) {
      if (e.activityType !== "MACHINE") continue;
      const lim = T ?? ct;
      if (safeSeconds(e.seconds) > lim + 1e-9)
        out.push({ id: `mac-${v.key}-${e.id}`, tone: "critical", title: `Machine "${e.name}" (${r1(e.seconds)}) is longer than ${T ? "the target" : "the operator cycle"} ${r1(lim)}`, detail: `The machine limits the output${res.views.length > 1 ? ` for ${v.label}` : ""}, even if the operator has slack. Reduce the machine time or add machine capacity.` });
    }
  }

  // 6. Modelos / mix
  if (T && d.models.length > 1) {
    const per = d.models.map((m) => {
      const els = d.elements.map((e) => ({ id: e.id, name: e.name, operatorId: e.operatorId, valueCategory: e.valueCategory, activityType: e.activityType, seconds: timeFor(e, m.model) }));
      return { m: m.model, ct: analyze(d.operators, els, T).bottleneck?.ctSeconds ?? 0 };
    });
    const bad = per.filter((p) => p.ct > T + 1e-9);
    if (bad.length && (d.modelMode === "WEIGHTED_MIX" ? ct <= T + 1e-9 : bad.length < per.length))
      out.push({ id: "mix", tone: "warning", title: `${bad.map((b) => b.m).join(", ")} above the target`, detail: `${bad.map((b) => `${b.m} ${r1(b.ct)}`).join(", ")} vs target ${r1(T)}. ${d.modelMode === "WEIGHTED_MIX" ? "The mix average hides it: sequence the families (heijunka) and do not run them in long batches." : "Balance for the critical family or sequence the families."}` });
  }

  if (!out.some((r) => r.tone === "critical" || r.tone === "warning"))
    out.unshift({ id: "ok", tone: "ok", title: T ? "The scenario meets the target and is well balanced" : "The scenario is well balanced", detail: T ? "" : "Set a target CT to also check the number of operators." });
  return out;
}
