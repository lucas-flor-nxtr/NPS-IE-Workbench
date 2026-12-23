// Motor físico de dimensionamento de buffers. Não depende de nenhuma máquina, produto ou planta.
//
// Lógica
// 1. Taxa de cada máquina por modelo = 3600 ÷ CT × OEE. Estações de uma mesma máquina dividem
//    esse recurso: nunca se produz acima dele.
// 2. Carga diária = Σ demanda ÷ taxa. Acima das horas da linha, a máquina só é viável se tiver
//    horas extras (pausas) configuradas; senão o processo é declarado inviável.
// 3. Máquinas sem troca rodam contínuas, no ritmo da demanda (sem rajadas artificiais).
//    Máquinas com troca rodam em lotes, na sequência de menor troca, por estação.
// 4. Cada máquina com troca tem o seu intervalo: o menor em que paga uma rodada de trocas com a
//    sua folga (ou a regra da planta, se maior). Lote = demanda no intervalo. Horas extras
//    configuradas = a máquina roda nas pausas, o que aumenta a folga e reduz o lote.
// 5. Buffer = oscilação da máquina anterior + oscilação da seguinte (sem sincronia de sequência,
//    pior alinhamento) + pausas + segurança. Supermercado = soma do que cada modelo precisa
//    guardar, cada um arredondado a contenedores (o máximo simultâneo fica só como referência).
import { bestCycle, routePositions, setupCost, type MachineDef, type Scenario } from "./buffer-engine";

const EPS = 1e-9;

export type MachineStatus = "sem-uso" | "ok" | "extra" | "inviavel" | "dados";

export interface StationPlan {
  index: number;
  models: string[];
  batch: boolean; // em lotes (há troca na estação) ou contínua
  setupMin: number; // trocas por ciclo nesta estação
}

export interface PlanTask {
  station: number;
  type: "prod" | "setup";
  model: string;
  from?: string;
  start: number; // h no ciclo da célula (já deslocado)
  end: number;
  qty: number;
}

export interface Seg {
  model: string;
  start: number;
  end: number;
  rate: number; // pcs/h
}

export interface MachinePlan {
  id: string;
  name: string;
  stations: number;
  members: string[];
  missing: string[]; // modelos roteados sem CT
  rates: Record<string, number>; // capacidade por modelo (pcs/h) com a máquina só nele
  loadH: number; // horas/dia de produção para a demanda
  util: number; // loadH ÷ horas da linha
  status: MachineStatus;
  cyclic: boolean;
  stationPlans: StationPlan[];
  setupPerCycleMin: number;
  minCycleH: number; // 0 = sem trocas
  setupLossH: number; // horas/dia de troca no ciclo adotado
  extraAvailH: number;
  extraUsedH: number;
  extraNeededH: number; // horas/dia que faltariam (inviável)
  deficitPcsDay: number;
  breakPcs: Record<string, number>; // peças/dia produzidas nas horas extras
  tasks: PlanTask[];
  segs: Seg[];
  offsetH: number;
  cycleH: number; // intervalo de troca desta máquina (h); contínua = horas do dia
  lots: Record<string, number>; // lote por modelo nesta máquina
  fixedRule: boolean;
  fixedTooShort: boolean;
}

export interface BufferPlan {
  key: string;
  modelId: string;
  boundary: number;
  fromId: string;
  toId: string;
  status: "ok" | "dados" | "inviavel";
  note: string | null;
  lot: number | null; // maior lote do modelo no roteiro (null = contínuo)
  inLot: number | null;
  outLot: number | null;
  swingIn: number; // oscilação causada pelos lotes da máquina anterior
  swingOut: number; // oscilação causada pelos lotes da máquina seguinte
  inMode: "lote" | "continuo";
  outMode: "lote" | "continuo";
  inRate: number; // pcs/h enquanto a anterior produz o modelo
  outRate: number;
  demandRate: number;
  startPcs: number; // estoque mínimo no início do ciclo
  maxPcs: number; // maior acúmulo
  breakPcs: number; // parcela devida às horas extras
  safetyPcs: number; // cobertura de segurança
  capacityPcs: number | null; // arredondado ao contenedor
  multiple: number;
  containers: number | null;
  coverageH: number | null;
  inWindows: [number, number][];
  outWindows: [number, number][];
  curve: number[]; // estoque em CURVE_POINTS+1 pontos de 0 a curveH
  curveH: number;
  peakAt: number;
}

export interface Supermarket {
  boundary: number;
  pairs: string[];
  sumOfPeaks: number;
  simultaneousPcs: number;
  capacityPcs: number; // Σ da capacidade de cada modelo (cada um arredondado ao contenedor): o espaço que o supermercado precisa reservar
  containers: number | null; // Σ dos contenedores de cada modelo (null se faltar múltiplo)
  simultaneousCapacityPcs: number; // máx. Σ peças arredondadas ao contenedor, simultâneo (só referência)
  simultaneousContainers: number | null; // máx. Σ contenedores simultâneos (só referência)
  startPcs: number;
  peakAt: number;
  open: number;
}

export type CycleDriver =
  | { kind: "setup"; machineId: string }
  | { kind: "lote"; modelId: string; machineId: string }
  | { kind: "fixo" }
  | { kind: "nenhum" };

export interface FlowAnalysis {
  hoursPerDay: number;
  cycleH: number;
  setupCycleH: number;
  driver: CycleDriver;
  fixedCycleH: number | null; // regra informada
  fixedTooShort: boolean; // regra menor que o mínimo possível
  safetyH: number;
  feasible: boolean;
  lots: Record<string, number | null>;
  demandRate: Record<string, number>;
  forcedLots: { modelId: string; machineId: string }[]; // contínuo forçado a lote por troca
  ignoredMinLots: string[]; // lote mínimo sem máquina com troca no roteiro
  machines: Record<string, MachinePlan>;
  buffers: BufferPlan[];
  supermarkets: Supermarket[];
  missingDemand: string[];
  totals: { capacityPcs: number; containers: number; startPcs: number; undefinedCount: number; infeasibleCount: number };
}

export const CURVE_POINTS = 240;

// Demanda informada por dia ou por semana (célula inteira). Retorna o divisor para chegar em peças/dia.
export function demandDivisor(sc: Scenario): number {
  if (sc.demandUnit !== "semana") return 1;
  const d = sc.daysPerWeek ?? 5;
  return d > 0 && d <= 7 ? d : 5;
}

export function machineRate(k: MachineDef, modelId: string): number {
  const ct = k.ct[modelId];
  if (ct == null || !(ct > 0) || !(k.oee > 0)) return 0;
  return (3600 * k.oee) / ct;
}

export function stationCount(k: MachineDef): number {
  const s = Math.round(k.stations ?? 1);
  return Number.isFinite(s) && s >= 1 ? Math.min(s, 8) : 1;
}

export function extraHoursOf(k: MachineDef): number {
  const e = k.extraHours ?? 0;
  return Number.isFinite(e) && e > 0 ? Math.min(24, e) : 0;
}

// ---------- programação de uma máquina ----------
interface Layout {
  groups: string[][]; // ordem de produção por estação
  setupMin: number[];
  batch: boolean[];
}

type Task = { type: "prod" | "setup"; model: string; from?: string; amount: number };

function taskList(k: MachineDef, order: string[], lot: (m: string) => number): Task[] {
  const list: Task[] = [];
  order.forEach((m, i) => {
    list.push({ type: "prod", model: m, amount: lot(m) });
    const next = order[(i + 1) % order.length];
    const st = order.length >= 2 ? setupCost(k, m, next) / 60 : 0;
    if (st > EPS) list.push({ type: "setup", model: next, from: m, amount: st });
  });
  return list;
}

// Recurso comum: estações contínuas reservam a fração d·CT/(3600·OEE); as estações em lote
// dividem o restante, uma peça de cada por vez (alternância). Estação em troca não consome recurso.
function simulate(
  k: MachineDef,
  layout: Layout,
  dRate: Record<string, number>,
  lot: (m: string) => number,
): { tasks: PlanTask[]; segs: Seg[]; finish: number } {
  let contShare = 0;
  for (let s = 0; s < layout.groups.length; s++)
    if (!layout.batch[s]) for (const m of layout.groups[s]) contShare += (dRate[m] * (k.ct[m] ?? 0)) / (3600 * k.oee);
  const free = 1 - contShare;
  const lists = layout.groups.map((g, s) => (layout.batch[s] ? taskList(k, g, lot) : []));
  const tasks: PlanTask[] = [];
  const segs: Seg[] = [];
  if (lists.some((l) => l.length) && !(free > EPS)) return { tasks, segs, finish: Infinity };
  const idx = lists.map(() => 0);
  const rem = lists.map((l) => (l.length ? l[0].amount : 0));
  const started = lists.map(() => 0);
  let t = 0;
  for (let guard = 0; guard < 20000; guard++) {
    const active: number[] = [];
    for (let s = 0; s < lists.length; s++) {
      while (idx[s] < lists[s].length && !(rem[s] > EPS)) {
        idx[s]++;
        started[s] = t;
        rem[s] = idx[s] < lists[s].length ? lists[s][idx[s]].amount : 0;
      }
      if (idx[s] < lists[s].length) active.push(s);
    }
    if (!active.length) break;
    const prod = active.filter((s) => lists[s][idx[s]].type === "prod");
    const ctSum = prod.reduce((a, s) => a + (k.ct[lists[s][idx[s]].model] ?? 0), 0);
    const rate = prod.length && ctSum > 0 ? (free * 3600 * k.oee) / ctSum : 0;
    let dt = Infinity;
    for (const s of active) {
      const task = lists[s][idx[s]];
      const need = task.type === "setup" ? rem[s] : rate > 0 ? rem[s] / rate : Infinity;
      if (need < dt) dt = need;
    }
    if (!Number.isFinite(dt)) return { tasks, segs, finish: Infinity };
    for (const s of active) {
      const task = lists[s][idx[s]];
      if (task.type === "setup") rem[s] -= dt;
      else {
        if (dt > EPS) segs.push({ model: task.model, start: t, end: t + dt, rate });
        rem[s] -= rate * dt;
      }
      if (rem[s] <= 1e-7) {
        tasks.push({ station: s, type: task.type, model: task.model, from: task.from, start: started[s], end: t + dt, qty: task.type === "prod" ? task.amount : 0 });
        rem[s] = 0;
      }
    }
    t += dt;
  }
  return { tasks, segs, finish: t };
}

function minCycleFor(k: MachineDef, layout: Layout, dRate: Record<string, number>): number {
  if (!layout.batch.some(Boolean)) return 0;
  const fits = (T: number) => simulate(k, layout, dRate, (m) => dRate[m] * T).finish <= T * (1 + 1e-9) + 1e-9;
  let lo = Math.max(...layout.setupMin) / 60;
  let hi = Math.max(lo * 2, 0.05);
  let n = 0;
  while (!fits(hi)) {
    lo = hi;
    hi *= 2;
    if (++n > 30) return Infinity;
  }
  for (let i = 0; i < 60 && hi - lo > 1e-6; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

function makeLayout(k: MachineDef, members: string[], assign: number[], n: number): Layout {
  const raw: string[][] = Array.from({ length: n }, () => []);
  members.forEach((m, i) => raw[assign[i]].push(m));
  const groups: string[][] = [];
  const setupMin: number[] = [];
  const batch: boolean[] = [];
  for (const g of raw) {
    if (!g.length) continue;
    const seq = g.length >= 2 ? bestCycle(g, (a, b) => setupCost(k, a, b)) : null;
    const total = seq ? seq.total : 0;
    groups.push(seq ? seq.order : g);
    setupMin.push(total);
    batch.push(total > EPS);
  }
  return { groups, setupMin, batch };
}

function partitions(n: number, maxBlocks: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (i: number, used: number) => {
    if (out.length >= 4140) return;
    if (i === n) return void out.push(cur.slice());
    for (let b = 0; b <= Math.min(used, maxBlocks - 1); b++) {
      cur[i] = b;
      rec(i + 1, Math.max(used, b + 1));
    }
  };
  rec(0, 0);
  return out;
}

function greedyAssign(members: string[], n: number, load: (id: string) => number): number[] {
  const loads = new Array(n).fill(0);
  const out = new Array(members.length).fill(0);
  members
    .map((m, i) => ({ i, l: load(m) }))
    .sort((a, b) => b.l - a.l)
    .forEach((x) => {
      let j = 0;
      for (let s = 1; s < n; s++) if (loads[s] < loads[j]) j = s;
      out[x.i] = j;
      loads[j] += x.l;
    });
  return out;
}

// ---------- trajetórias exatas (lineares por partes) ----------
function cumAt(segs: Seg[], t: number): number {
  let c = 0;
  for (const s of segs) if (t > s.start) c += s.rate * (Math.min(t, s.end) - s.start);
  return c;
}

function windows(segs: Seg[]): [number, number][] {
  const w = segs.map((s) => [s.start, s.end] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const x of w) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], x[1]);
    else out.push([x[0], x[1]]);
  }
  return out;
}

const ceilTo = (x: number, mult: number) => (x <= 1e-6 ? 0 : mult > 0 ? Math.ceil(x / mult - 1e-6) * mult : Math.ceil(x - 1e-6));

// ---------- análise ----------
export function analyzeFlow(sc: Scenario, opts: { setupFactor?: Record<string, number>; ctFactor?: Record<string, number> } = {}): FlowAnalysis {
  const H = sc.hoursPerDay > 0 ? Math.min(24, sc.hoursPerDay) : 24;
  const safetyH = sc.safetyH != null && sc.safetyH > 0 ? sc.safetyH : 0;
  const active = sc.models.filter((m) => m.active);
  const missingDemand = active.filter((m) => !(m.demandPerDay != null && m.demandPerDay > 0)).map((m) => m.id);
  const models = active.filter((m) => m.demandPerDay != null && m.demandPerDay > 0);
  const perDay = demandDivisor(sc);
  const dRate: Record<string, number> = Object.fromEntries(models.map((m) => [m.id, (m.demandPerDay as number) / perDay / H]));
  const defs: Record<string, MachineDef> = {};
  for (const k of sc.machines) {
    const f = opts.setupFactor?.[k.id];
    const g = opts.ctFactor?.[k.id];
    let d: MachineDef =
      f == null
        ? k
        : { ...k, setupMin: (k.setupMin || 0) * f, setupOverrides: Object.fromEntries(Object.entries(k.setupOverrides).map(([a, v]) => [a, v * f])) };
    if (g != null) d = { ...d, ct: Object.fromEntries(Object.entries(d.ct).map(([m, v]) => [m, v == null ? v : v * g])) };
    defs[k.id] = d;
  }
  const positions = Object.fromEntries(models.map((m) => [m.id, routePositions(sc, m.id)]));
  const complete = new Set(models.filter((m) => positions[m.id].length > 0 && positions[m.id].every((p) => machineRate(defs[p.machineId], m.id) > 0)).map((m) => m.id));

  const machines: Record<string, MachinePlan> = {};
  const layouts: Record<string, Layout> = {};
  const schedDefs: Record<string, MachineDef> = {};
  for (const k0 of sc.machines) {
    const k = defs[k0.id];
    const routed = models.filter((m) => positions[m.id].some((p) => p.machineId === k.id)).map((m) => m.id);
    const members = routed.filter((id) => complete.has(id));
    const missing = routed.filter((id) => !(machineRate(k, id) > 0));
    const rates = Object.fromEntries(routed.map((id) => [id, machineRate(k, id)]));
    const loadH = members.reduce((a, id) => a + (dRate[id] * H) / rates[id], 0);
    const nSt = stationCount(k);
    const p: MachinePlan = {
      id: k.id,
      name: k.name,
      stations: nSt,
      members,
      missing,
      rates,
      loadH,
      util: loadH / H,
      status: !routed.length ? "sem-uso" : missing.length ? "dados" : "ok",
      cyclic: false,
      stationPlans: [],
      setupPerCycleMin: 0,
      minCycleH: 0,
      setupLossH: 0,
      extraAvailH: extraHoursOf(k),
      extraUsedH: 0,
      extraNeededH: 0,
      deficitPcsDay: 0,
      breakPcs: {},
      tasks: [],
      segs: [],
      offsetH: 0,
      cycleH: 0,
      lots: {},
      fixedRule: false,
      fixedTooShort: false,
    };
    machines[k.id] = p;
    if (!members.length) continue;
    const E0 = extraHoursOf(k);
    const kS: MachineDef = E0 > 0 ? { ...k, oee: (k.oee * (H + E0)) / H } : k;
    schedDefs[k.id] = kS;

    const cands =
      nSt === 1
        ? [members.map(() => 0)]
        : nSt >= members.length
          ? [members.map((_, i) => i)]
          : members.length <= 8
            ? partitions(members.length, nSt)
            : [greedyAssign(members, nSt, (id) => dRate[id] / rates[id])];
    let best: { layout: Layout; cyc: number; setups: number } | null = null;
    for (const a of cands) {
      const layout = makeLayout(kS, members, a, nSt);
      const cyc = minCycleFor(kS, layout, dRate);
      const setups = layout.setupMin.reduce((x, y) => x + y, 0);
      if (!best || cyc < best.cyc - 1e-6 || (Math.abs(cyc - best.cyc) <= 1e-6 && setups < best.setups - 1e-6)) best = { layout, cyc, setups };
    }
    const b = best!;
    layouts[k.id] = b.layout;
    p.cyclic = b.layout.batch.some(Boolean);
    p.setupPerCycleMin = b.setups;
    p.minCycleH = b.cyc;
    p.stationPlans = b.layout.groups.map((g, i) => ({ index: i, models: g, batch: b.layout.batch[i], setupMin: b.layout.setupMin[i] }));

    // capacidade (horas extras = máquina roda nas pausas, sempre que configurado)
    if (p.status !== "ok") continue;
    const E = p.extraAvailH;
    const capH = H + E;
    // 100% sem troca ainda é viável (sem folga = risco, sinalizado nas recomendações)
    if (!Number.isFinite(b.cyc) || loadH > capH + 1e-3 || (p.cyclic && loadH + EPS >= capH)) {
      p.status = "inviavel";
      p.extraNeededH = Math.max(0, loadH + (p.cyclic ? b.setups / 60 : 0) - capH);
      p.deficitPcsDay = loadH > capH ? members.reduce((x, id) => x + dRate[id] * H * (1 - capH / loadH), 0) : 0;
    } else if (E > 0 && (p.cyclic || loadH > H + EPS)) {
      p.status = "extra";
      p.extraUsedH = p.cyclic ? E : loadH - H;
      const frac = p.cyclic ? E / (H + E) : p.extraUsedH / loadH;
      for (const id of members) p.breakPcs[id] = dRate[id] * H * frac;
    }
  }

  // intervalo de troca de cada máquina (o menor possível, ou a regra da planta se maior)
  const fixed = sc.fixedCycleH != null && sc.fixedCycleH > 0 ? sc.fixedCycleH : null;
  let fixedTooShort = false;
  let setupCycle = 0;
  let cycle = 0;
  let driver: CycleDriver = { kind: "nenhum" };
  const lots: Record<string, number | null> = Object.fromEntries(models.map((m) => [m.id, null]));
  const infeasibleModels = new Set<string>();
  for (const p of Object.values(machines)) {
    if (p.status === "inviavel") for (const id of p.members) infeasibleModels.add(id);
    if (!p.members.length || (p.status !== "ok" && p.status !== "extra")) continue;
    const k = schedDefs[p.id];
    const layout = layouts[p.id];
    if (p.cyclic) {
      let T = p.minCycleH;
      setupCycle = Math.max(setupCycle, T);
      if (fixed != null) {
        if (fixed + 1e-9 >= T) {
          T = fixed;
          p.fixedRule = true;
        } else {
          fixedTooShort = true;
          p.fixedTooShort = true;
        }
      }
      p.cycleH = T;
      if (T > cycle) {
        cycle = T;
        driver = p.fixedRule ? { kind: "fixo" } : { kind: "setup", machineId: p.id };
      }
      const sim = simulate(k, layout, dRate, (m) => dRate[m] * T);
      const cont: Seg[] = [];
      layout.groups.forEach((g, st) => {
        if (!layout.batch[st]) for (const m of g) cont.push({ model: m, start: 0, end: T, rate: dRate[m] });
      });
      p.tasks = sim.tasks;
      p.segs = [...sim.segs, ...cont];
      p.setupLossH = (p.setupPerCycleMin / 60) * (H / T);
      layout.groups.forEach((g, st) => {
        if (layout.batch[st]) for (const m of g) {
          p.lots[m] = dRate[m] * T;
          lots[m] = Math.max(lots[m] ?? 0, dRate[m] * T);
        }
      });
    } else {
      p.cycleH = H;
      p.segs = p.members.map((m) => ({ model: m, start: 0, end: H, rate: dRate[m] }));
      p.tasks = layout.groups.flatMap((g, st) => g.map((m) => ({ station: st, type: "prod" as const, model: m, start: 0, end: H, qty: dRate[m] * H })));
    }
  }
  const anyCyclic = cycle > 0;

  // desvio acumulado de cada máquina em relação ao ritmo da demanda (periódico no seu intervalo)
  type Dev = { T: number; fn: (t: number) => number; min: number; max: number; tMin: number; tMax: number; pts: number[] };
  const devCache = new Map<string, Dev>();
  const devOf = (mid: string, model: string): Dev => {
    const key = `${mid}|${model}`;
    const hit = devCache.get(key);
    if (hit) return hit;
    const p = machines[mid];
    const T = p.cyclic ? p.cycleH : H;
    const segs = p.segs.filter((x) => x.model === model);
    const d = dRate[model];
    const base = (t: number) => cumAt(segs, t) - d * t;
    const pts = [0, T, ...segs.flatMap((x) => [x.start, x.end])];
    let mn = Infinity;
    let mx = -Infinity;
    let tMin = 0;
    let tMax = 0;
    for (const t of pts) {
      const v = base(t);
      if (v < mn) [mn, tMin] = [v, t];
      if (v > mx) [mx, tMax] = [v, t];
    }
    const fn = (t: number) => {
      const u = ((t % T) + T) % T;
      return base(u);
    };
    const dv = { T, fn, min: mn, max: mx, tMin, tMax, pts: pts.filter((x) => x >= 0 && x <= T) };
    devCache.set(key, dv);
    return dv;
  };

  // pares de buffer
  type Pair = { key: string; model: string; boundary: number; from: string; to: string };
  const pairs: Pair[] = [];
  for (const m of models)
    positions[m.id].forEach((pos, i, arr) => {
      if (i === 0) return;
      pairs.push({ key: `${m.id}|${pos.stage - 1}`, model: m.id, boundary: pos.stage - 1, from: arr[i - 1].machineId, to: pos.machineId });
    });

  // buffers: cada máquina segue o seu intervalo, sem sincronia de sequência (pior alinhamento)
  const buffers: BufferPlan[] = [];
  const stockOf: Record<string, (t: number, phi: number) => number> = {};
  for (const p of pairs) {
    const mult = Math.max(0, sc.multiples[p.model]?.[p.boundary] ?? 0);
    const U = machines[p.from];
    const W = machines[p.to];
    const inBatch = U?.stationPlans.some((x) => x.batch && x.models.includes(p.model)) ?? false;
    const outBatch = W?.stationPlans.some((x) => x.batch && x.models.includes(p.model)) ?? false;
    const b: BufferPlan = {
      key: p.key,
      modelId: p.model,
      boundary: p.boundary,
      fromId: p.from,
      toId: p.to,
      status: "dados",
      note: null,
      lot: lots[p.model] ?? null,
      inLot: U?.lots[p.model] ?? null,
      outLot: W?.lots[p.model] ?? null,
      inMode: inBatch ? "lote" : "continuo",
      outMode: outBatch ? "lote" : "continuo",
      inRate: 0,
      outRate: 0,
      demandRate: dRate[p.model] ?? 0,
      startPcs: 0,
      maxPcs: 0,
      swingIn: 0,
      swingOut: 0,
      safetyPcs: 0,
      breakPcs: 0,
      capacityPcs: null,
      multiple: mult,
      containers: null,
      coverageH: null,
      inWindows: [],
      outWindows: [],
      curve: [],
      curveH: 0,
      peakAt: 0,
    };
    buffers.push(b);
    if (!complete.has(p.model)) {
      b.note = "Falta tempo de ciclo em alguma máquina do roteiro desta família.";
      continue;
    }
    if (infeasibleModels.has(p.model)) {
      b.status = "inviavel";
      const who = Object.values(machines).filter((x) => x.status === "inviavel" && x.members.includes(p.model)).map((x) => x.name);
      b.note = `Não dimensionado: ${who.join(", ")} não tem capacidade para a demanda desta família.`;
      continue;
    }
    const inSegs = U.segs.filter((x) => x.model === p.model);
    const outSegs = W.segs.filter((x) => x.model === p.model);
    b.inRate = Math.max(0, ...inSegs.map((x) => x.rate));
    b.outRate = Math.max(0, ...outSegs.map((x) => x.rate));
    b.inWindows = inBatch ? windows(inSegs) : [];
    b.outWindows = outBatch ? windows(outSegs) : [];
    const du = devOf(p.from, p.model);
    const dw = devOf(p.to, p.model);
    const brk = (U.breakPcs[p.model] ?? 0) + (W.breakPcs[p.model] ?? 0);
    const safety = b.demandRate * safetyH;
    b.status = "ok";
    b.swingIn = du.max - du.min;
    b.swingOut = dw.max - dw.min;
    b.breakPcs = brk;
    b.safetyPcs = safety;
    const base0 = dw.max - du.min;
    b.startPcs = base0 + brk + safety;
    b.maxPcs = b.swingIn + b.swingOut + brk + safety;
    b.capacityPcs = ceilTo(b.maxPcs, mult);
    b.containers = mult > 0 ? Math.round(b.capacityPcs / mult) : null;
    b.coverageH = b.demandRate > 0 ? b.capacityPcs / b.demandRate : null;
    // trajetória no pior alinhamento: o mínimo da anterior coincide com o máximo da seguinte
    const align = du.tMin - dw.tMax;
    const S = (t: number, phi: number) => Math.max(0, b.startPcs + du.fn(t) - dw.fn(t - phi));
    stockOf[p.key] = S;
    const Hc = Math.max(du.T, dw.T, anyCyclic ? 0 : H) * 2;
    b.curveH = Hc;
    let best = -1;
    for (let j = 0; j <= CURVE_POINTS; j++) {
      const t = (j / CURVE_POINTS) * Hc;
      const v = S(t, align);
      b.curve.push(v);
      if (v > best) [best, b.peakAt] = [v, t];
    }
  }

  // supermercados: maior soma simultânea (máquinas compartilhadas não produzem dois modelos ao mesmo tempo)
  const supermarkets: Supermarket[] = [];
  for (let bd = 0; bd < sc.buffers.length; bd++) {
    const list = buffers.filter((x) => x.boundary === bd);
    if (!list.length) continue;
    const ok = list.filter((x) => x.status === "ok");
    const Tmax = Math.max(H, ...ok.flatMap((x) => [machines[x.fromId].cycleH, machines[x.toId].cycleH]));
    const Hs = Tmax * 3;
    const NS = 600;
    let simPcs = 0;
    let cap = 0;
    let cont = 0;
    let peakAt = 0;
    const allMult = ok.every((x) => x.multiple > 0);
    for (let k = 0; k < 24 && ok.length; k++) {
      const phi = (k / 24) * Tmax;
      for (let j = 0; j <= NS; j++) {
        const t = (j / NS) * Hs;
        let sPcs = 0;
        let r = 0;
        let c = 0;
        for (const x of ok) {
          const v = Math.min(x.maxPcs, stockOf[x.key](t, phi));
          sPcs += v;
          r += ceilTo(v, x.multiple);
          if (x.multiple > 0) c += Math.ceil(v / x.multiple - 1e-6);
        }
        if (sPcs > simPcs) [simPcs, peakAt] = [sPcs, t];
        if (r > cap) cap = r;
        if (c > cont) cont = c;
      }
    }
    // Supermercado é por modelo: cada um precisa do seu próprio espaço, então o total é a soma
    // do que cada modelo precisa guardar (e não o máximo simultâneo, que supõe espaço compartilhado).
    supermarkets.push({
      boundary: bd,
      pairs: list.map((x) => x.key),
      sumOfPeaks: ok.reduce((a2, x) => a2 + x.maxPcs, 0),
      simultaneousPcs: simPcs,
      capacityPcs: ok.reduce((a2, x) => a2 + (x.capacityPcs ?? 0), 0),
      containers: ok.length && allMult ? ok.reduce((a2, x) => a2 + (x.containers ?? 0), 0) : null,
      simultaneousCapacityPcs: cap,
      simultaneousContainers: ok.length && allMult ? cont : null,
      startPcs: ok.reduce((a2, x) => a2 + x.startPcs, 0),
      peakAt,
      open: list.length - ok.length,
    });
  }

  const totals = { capacityPcs: 0, containers: 0, startPcs: 0, undefinedCount: 0, infeasibleCount: 0 };
  for (const s of supermarkets) {
    totals.capacityPcs += s.capacityPcs;
    totals.containers += s.containers ?? 0;
    totals.startPcs += s.startPcs;
  }
  for (const b of buffers) {
    if (b.status === "dados") totals.undefinedCount++;
    if (b.status === "inviavel") totals.infeasibleCount++;
  }
  for (const id of missingDemand)
    routePositions(sc, id).forEach((pos, i) => {
      if (i > 0) totals.undefinedCount++;
    });

  return {
    hoursPerDay: H,
    cycleH: anyCyclic ? cycle : 0,
    setupCycleH: setupCycle,
    driver,
    fixedCycleH: fixed,
    fixedTooShort,
    safetyH,
    feasible: !Object.values(machines).some((p) => p.status === "inviavel"),
    lots,
    demandRate: dRate,
    forcedLots: [],
    ignoredMinLots: [],
    machines,
    buffers,
    supermarkets,
    missingDemand,
    totals,
  };
}
