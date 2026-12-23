import { NUM_LOCALE } from "./lang";
// Motor de dimensionamento de buffers entre células + dados da célula da jaqueta (planilha v3).
// Puro TypeScript, sem dependências de UI.

export type Premise = "planilha" | "sincronizada" | "plena";
export type ModelKind = "campanha" | "continuo";

export interface StageDef {
  id: string;
  name: string;
}

export interface BufferDef {
  code: string;
  name: string;
}

export interface ModelDef {
  id: string;
  name: string;
  active: boolean;
  kind: ModelKind;
  campaign: number;
  demandPerDay: number | null;
}

export interface MachineDef {
  id: string;
  name: string;
  oee: number;
  setupMin: number;
  lotsPerCycle: number;
  ct: Record<string, number | null>;
  setupOverrides: Record<string, number>;
  note?: string;
  /** Estações (lados/ninhos) que compartilham o mesmo recurso; 1 = máquina comum. */
  stations?: number;
  /** Horas por dia em que a máquina pode rodar além das horas da linha (pausas). 0 = nenhuma. */
  extraHours?: number;
}

export interface Scenario {
  name: string;
  stages: StageDef[];
  buffers: BufferDef[];
  models: ModelDef[];
  machines: MachineDef[];
  routes: Record<string, (string | null)[]>;
  multiples: Record<string, (number | null)[]>;
  premise: Premise;
  hoursPerDay: number;
  maxUtil: number;
  fixedCycleH?: number | null; // regra de troca da planta (h); vazio = menor possível
  safetyH?: number | null; // cobertura de segurança (h de demanda)
  demandUnit?: "dia" | "semana";
  daysPerWeek?: number | null;
  campaignModel?: string | null; // última campanha simulada
  campaignQty?: number | null;
}

export type MachineRole = "campanha" | "flexivel" | "dedicada" | "sem-uso";

export interface MachineModelInfo {
  modelId: string;
  rate: number;
  effRate: number;
  lot: number | null;
  lotTime: number;
  away: number | null;
  inRotation: boolean;
}

export interface MachineAnalysis {
  id: string;
  name: string;
  role: MachineRole;
  members: string[];
  rotation: string[];
  unknownLoad: string[];
  lotsPerCycle: number;
  setupPerRotation: number;
  setupListOrder: number;
  setupWorst: number | null;
  uniformSetups: boolean;
  rotationTime: number;
  productionTime: number;
  setupTime: number;
  load: number;
  util: number;
  isBottleneck: boolean;
  infeasible: boolean;
  perModel: Record<string, MachineModelInfo>;
  missingCt: string[];
}

export type CaseKind =
  | "campanha-dedicada"
  | "dedicada-campanha"
  | "campanha-campanha"
  | "dedicada-dedicada";

export type ComponentKey = "ausencia" | "setup" | "deficit" | "arredondamento";

export interface BufferComponent {
  key: ComponentKey;
  value: number;
  formula: string;
}

export type BufferStatus = "ok" | "limitado" | "indefinido" | "erro";

export interface BufferAnalysis {
  key: string;
  modelId: string;
  boundary: number;
  fromId: string;
  toId: string;
  caseKind: CaseKind;
  status: BufferStatus;
  components: BufferComponent[];
  need: number;
  cap: number | null;
  shortfall: number;
  final: number | null;
  multiple: number;
  containers: number | null;
  peak: number | null;
  peakContainers: number | null;
  peakWorst: number | null;
  accumulation: number;
  consumptionRate: number;
  rU: number;
  rW: number;
  rWn: number;
  setupIntoMin: number;
  deficit: number;
  rebuildH: number | null;
  coverageDays: number | null;
  isLast: boolean;
  notes: string[];
}

export interface Analysis {
  cycleH: number;
  cycleFromCampaigns: boolean;
  bottleneckId: string | null;
  machines: Record<string, MachineAnalysis>;
  buffers: BufferAnalysis[];
  totals: {
    final: number;
    containers: number;
    peak: number;
    peakContainers: number;
    undefinedCount: number;
  };
}

const EPS = 1e-9;

export const CASE_LABEL: Record<CaseKind, string> = {
  "campanha-dedicada": "Máquina de campanha → máquina contínua",
  "dedicada-campanha": "Máquina contínua → máquina de campanha",
  "campanha-campanha": "Máquina de campanha → máquina de campanha",
  "dedicada-dedicada": "Fluxo contínuo (sem troca de família)",
};

export const CASE_RULE: Record<CaseKind, string> = {
  "campanha-dedicada":
    "Cobre o consumo do cliente enquanto o fornecedor roda as outras famílias e faz as trocas. Limitado ao lote do fornecedor.",
  "dedicada-campanha":
    "Protege o cliente durante o setup do fornecedor e guarda o déficit quando o cliente é mais rápido durante a campanha.",
  "campanha-campanha":
    "As duas máquinas trocam de família: o buffer protege o setup do fornecedor (operação sincronizada).",
  "dedicada-dedicada":
    "Sem troca de família: só a proteção de setup, quando houver. Diferença de ritmo não se resolve com estoque.",
};

export const COMPONENT_LABEL: Record<ComponentKey, string> = {
  ausencia: "Cobertura da ausência",
  setup: "Proteção de setup",
  deficit: "Déficit de velocidade",
  arredondamento: "Arredondamento ao contenedor",
};

export const PREMISE_LABEL: Record<Premise, string> = {
  planilha: "Nominal (v3)",
  sincronizada: "Sincronizada",
  plena: "Velocidade plena",
};

// ---------- formatação pt-BR ----------
const nf0 = new Intl.NumberFormat(NUM_LOCALE, { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat(NUM_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat(NUM_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmt0 = (x: number) => nf0.format(Math.round(x) || 0);
export const fmt1 = (x: number) => nf1.format(x);
export const fmt2 = (x: number) => nf2.format(x);
export const fmtH = (x: number) => `${Math.abs(x) < 10 ? fmt2(x) : fmt1(x)} h`;
export const fmtPct = (x: number) => `${nf0.format(Math.round(x * 100))}%`;
export const fmtMin = (x: number) => `${nf0.format(Math.round(x))} min`;
export const plural = (n: number, one: string, many: string) => `${fmt0(n)} ${Math.round(n) === 1 ? one : many}`;
export const fmtDelta = (x: number) => (Math.round(x) > 0 ? `+${fmt0(x)}` : Math.round(x) < 0 ? `−${fmt0(-x)}` : "0");

// ---------- utilidades ----------
export function rateOf(machine: MachineDef, modelId: string): number {
  const ct = machine.ct[modelId];
  if (ct == null || !(ct > 0) || !(machine.oee > 0)) return 0;
  return (3600 * machine.oee) / ct;
}

export function setupCost(machine: MachineDef, from: string, to: string): number {
  if (from === to) return 0;
  const o = machine.setupOverrides[`${from}>${to}`];
  if (o != null && Number.isFinite(o)) return Math.max(0, o);
  return Math.max(0, machine.setupMin || 0);
}

export function ceilMult(x: number, mult: number): number {
  if (!(x > 1e-6)) return 0;
  if (mult > 0) return Math.ceil(x / mult - 1e-6) * mult;
  return Math.ceil(x - 1e-6);
}

function cycleCost(order: string[], cost: (a: string, b: string) => number): number {
  if (order.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < order.length; i++) total += cost(order[i], order[(i + 1) % order.length]);
  return total;
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  const out: T[][] = [];
  items.forEach((item, i) => {
    const rest = items.slice(0, i).concat(items.slice(i + 1));
    for (const p of permutations(rest)) out.push([item, ...p]);
  });
  return out;
}

// Sequência cíclica de menor troca (exata até 12 modelos; heurística acima disso).
export function bestCycle(
  ids: string[],
  cost: (a: string, b: string) => number,
): { order: string[]; total: number; worst: number | null; listOrder: number } {
  const n = ids.length;
  const listOrder = cycleCost(ids, cost);
  if (n <= 2) return { order: ids.slice(), total: listOrder, worst: listOrder, listOrder };
  let bestOrder = ids.slice();
  let bestTotal = listOrder;
  let worst: number | null = null;
  if (n <= 8) {
    worst = listOrder;
    for (const p of permutations(ids.slice(1))) {
      const order = [ids[0], ...p];
      const c = cycleCost(order, cost);
      if (c < bestTotal - 1e-9) {
        bestTotal = c;
        bestOrder = order;
      }
      if (c > worst) worst = c;
    }
  } else if (n <= 12) {
    const full = 1 << n;
    const dp = new Float64Array(full * n).fill(Infinity);
    const parent = new Int16Array(full * n).fill(-1);
    dp[1 * n + 0] = 0;
    for (let mask = 1; mask < full; mask++) {
      if (!(mask & 1)) continue;
      for (let j = 0; j < n; j++) {
        const cur = dp[mask * n + j];
        if (!(mask & (1 << j)) || cur === Infinity) continue;
        for (let k = 1; k < n; k++) {
          if (mask & (1 << k)) continue;
          const nm = mask | (1 << k);
          const v = cur + cost(ids[j], ids[k]);
          if (v < dp[nm * n + k]) {
            dp[nm * n + k] = v;
            parent[nm * n + k] = j;
          }
        }
      }
    }
    let end = -1;
    let best = Infinity;
    for (let j = 1; j < n; j++) {
      const v = dp[(full - 1) * n + j] + cost(ids[j], ids[0]);
      if (v < best) {
        best = v;
        end = j;
      }
    }
    if (best < bestTotal - 1e-9 && end > 0) {
      const path: number[] = [];
      let mask = full - 1;
      let cur = end;
      while (cur > 0) {
        path.push(cur);
        const p = parent[mask * n + cur];
        mask &= ~(1 << cur);
        cur = p;
      }
      bestOrder = [ids[0], ...path.reverse().map((i) => ids[i])];
      bestTotal = best;
    }
  } else {
    const remaining = new Set(ids.slice(1));
    const order = [ids[0]];
    while (remaining.size) {
      const last = order[order.length - 1];
      let pick = "";
      let pc = Infinity;
      for (const r of remaining) {
        const c = cost(last, r);
        if (c < pc) {
          pc = c;
          pick = r;
        }
      }
      order.push(pick);
      remaining.delete(pick);
    }
    const c = cycleCost(order, cost);
    if (c < bestTotal - 1e-9) {
      bestTotal = c;
      bestOrder = order;
    }
  }
  return { order: bestOrder, total: bestTotal, worst, listOrder };
}

function demandRate(model: ModelDef, sc: Scenario): number {
  if (!(model.demandPerDay != null && model.demandPerDay > 0) || !(sc.hoursPerDay > 0)) return 0;
  return model.demandPerDay / sc.hoursPerDay;
}

export function routePositions(sc: Scenario, modelId: string): { stage: number; machineId: string }[] {
  const route = sc.routes[modelId] ?? [];
  const ids = new Set(sc.machines.map((m) => m.id));
  const out: { stage: number; machineId: string }[] = [];
  for (let s = 0; s < sc.stages.length; s++) {
    const mid = route[s];
    if (mid && ids.has(mid)) out.push({ stage: s, machineId: mid });
  }
  return out;
}

// ---------- análise ----------
export function analyze(sc: Scenario): Analysis {
  const models = sc.models.filter((m) => m.active);
  const modelById = Object.fromEntries(sc.models.map((m) => [m.id, m]));
  const machineById = Object.fromEntries(sc.machines.map((m) => [m.id, m]));
  const positions = Object.fromEntries(models.map((m) => [m.id, routePositions(sc, m.id)]));

  // membros e papel de cada máquina
  const machines: Record<string, MachineAnalysis> = {};
  for (const k of sc.machines) {
    const members = models.filter((m) => positions[m.id].some((p) => p.machineId === k.id)).map((m) => m.id);
    let role: MachineRole = "sem-uso";
    if (members.length >= 2) {
      let anySetup = false;
      for (const a of members) for (const b of members) if (a !== b && setupCost(k, a, b) > 0) anySetup = true;
      role = anySetup ? "campanha" : "flexivel";
    } else if (members.length === 1) role = "dedicada";
    const missingCt = members.filter((id) => !(rateOf(k, id) > 0));
    machines[k.id] = {
      id: k.id,
      name: k.name,
      role,
      members,
      rotation: [],
      unknownLoad: [],
      lotsPerCycle: role === "campanha" ? Math.max(1, Math.round(k.lotsPerCycle || 1)) : 1,
      setupPerRotation: 0,
      setupListOrder: 0,
      setupWorst: null,
      uniformSetups: true,
      rotationTime: 0,
      productionTime: 0,
      setupTime: 0,
      load: 0,
      util: 0,
      isBottleneck: false,
      infeasible: false,
      perModel: {},
      missingCt,
    };
  }

  // taxas efetivas por modelo e máquina (premissa)
  const eff: Record<string, Record<string, number>> = {};
  for (const m of models) {
    eff[m.id] = {};
    const pos = positions[m.id];
    let prevEff: number | null = null;
    pos.forEach((p, i) => {
      const k = machineById[p.machineId];
      const nominal = rateOf(k, m.id);
      let e = nominal;
      const intermediate = i > 0 && i < pos.length - 1;
      if (
        sc.premise === "sincronizada" &&
        machines[k.id].role === "campanha" &&
        intermediate &&
        prevEff != null &&
        prevEff > 0
      ) {
        e = Math.min(nominal, prevEff);
      }
      eff[m.id][k.id] = e;
      prevEff = e;
    });
  }

  // rotação e sequência das máquinas de campanha
  for (const k of sc.machines) {
    const ma = machines[k.id];
    if (ma.role !== "campanha") continue;
    const rot = ma.members.filter((id) => {
      const m = modelById[id];
      return m.kind === "campanha" || demandRate(m, sc) > 0;
    });
    ma.unknownLoad = ma.members.filter((id) => !rot.includes(id));
    const cost = (a: string, b: string) => setupCost(k, a, b);
    const seq = bestCycle(rot, cost);
    ma.rotation = seq.order;
    ma.setupPerRotation = rot.length >= 2 ? seq.total : 0;
    ma.setupListOrder = rot.length >= 2 ? seq.listOrder : 0;
    ma.setupWorst = rot.length >= 2 ? seq.worst : 0;
    const vals = new Set<number>();
    for (const a of ma.members) for (const b of ma.members) if (a !== b) vals.add(cost(a, b));
    ma.uniformSetups = vals.size <= 1;
  }
  for (const k of sc.machines) {
    const ma = machines[k.id];
    if (ma.role === "dedicada" || ma.role === "flexivel") {
      ma.unknownLoad = ma.members.filter((id) => {
        const m = modelById[id];
        return m.kind === "continuo" && !(demandRate(m, sc) > 0);
      });
    }
  }

  // ciclo do sistema (gargalo)
  let cycle = 0;
  let cycleFromCampaigns = false;
  for (const k of sc.machines) {
    const ma = machines[k.id];
    if (!ma.members.length) continue;
    let A = 0;
    let B = 0;
    for (const id of ma.members) {
      const m = modelById[id];
      const r = eff[id]?.[k.id] ?? 0;
      if (!(r > 0)) continue;
      if (m.kind === "campanha") A += Math.max(0, m.campaign) / r;
      else B += demandRate(m, sc) / r;
    }
    if (ma.role === "campanha") A += (ma.lotsPerCycle * ma.setupPerRotation) / 60;
    if (B >= 0.999) {
      ma.infeasible = true;
      continue;
    }
    const T = A / (1 - B);
    if (A > EPS && T > cycle) {
      cycle = T;
      cycleFromCampaigns = true;
    }
  }
  if (!(cycle > 0)) cycle = sc.hoursPerDay > 0 ? sc.hoursPerDay : 24;

  // lotes, rotação, carga
  for (const k of sc.machines) {
    const ma = machines[k.id];
    const n = ma.lotsPerCycle;
    for (const id of ma.members) {
      const m = modelById[id];
      const r = eff[id]?.[k.id] ?? 0;
      const nominal = rateOf(k, id);
      const dR = demandRate(m, sc);
      const inRotation = ma.role === "campanha" ? ma.rotation.includes(id) : false;
      let lot: number | null = null;
      if (m.kind === "campanha") lot = Math.max(0, m.campaign) / n;
      else if (dR > 0) lot = (dR * cycle) / n;
      const lotTime = lot != null && r > 0 ? lot / r : 0;
      ma.perModel[id] = { modelId: id, rate: nominal, effRate: r, lot, lotTime, away: null, inRotation };
    }
    if (ma.role === "campanha") {
      const prod = ma.rotation.reduce((s, id) => s + ma.perModel[id].lotTime, 0);
      ma.rotationTime = prod + ma.setupPerRotation / 60;
      for (const id of ma.rotation) ma.perModel[id].away = ma.rotationTime - ma.perModel[id].lotTime;
      ma.productionTime = prod * n;
      ma.setupTime = (ma.setupPerRotation / 60) * n;
      ma.load = ma.rotationTime * n;
    } else {
      let prod = 0;
      for (const id of ma.members) {
        const m = modelById[id];
        const r = ma.perModel[id].effRate;
        if (!(r > 0)) continue;
        if (m.kind === "campanha") prod += Math.max(0, m.campaign) / r;
        else prod += (demandRate(m, sc) * cycle) / r;
      }
      ma.productionTime = prod;
      ma.setupTime = 0;
      ma.load = prod;
      ma.rotationTime = prod;
    }
    ma.util = cycle > 0 ? ma.load / cycle : 0;
  }
  let bottleneckId: string | null = null;
  let maxU = 0;
  for (const k of sc.machines) {
    const ma = machines[k.id];
    if (ma.util > maxU + 1e-9) {
      maxU = ma.util;
      bottleneckId = k.id;
    }
  }
  if (bottleneckId) machines[bottleneckId].isBottleneck = true;

  // buffers
  const buffers: BufferAnalysis[] = [];
  for (const m of models) {
    const pos = positions[m.id];
    for (let i = 0; i < pos.length - 1; i++) {
      const U = machineById[pos[i].machineId];
      const W = machineById[pos[i + 1].machineId];
      const b = pos[i + 1].stage - 1;
      const maU = machines[U.id];
      const maW = machines[W.id];
      const mult = Math.max(0, sc.multiples[m.id]?.[b] ?? 0);
      const isLast = i + 1 === pos.length - 1;
      const uCamp = maU.role === "campanha";
      const wCamp = maW.role === "campanha";
      const caseKind: CaseKind =
        uCamp && !wCamp
          ? "campanha-dedicada"
          : !uCamp && wCamp
            ? "dedicada-campanha"
            : uCamp && wCamp
              ? "campanha-campanha"
              : "dedicada-dedicada";
      const rUn = rateOf(U, m.id);
      const rWn = rateOf(W, m.id);
      const rU = eff[m.id][U.id] ?? 0;
      const rW = eff[m.id][W.id] ?? 0;
      const ba: BufferAnalysis = {
        key: `${m.id}|${b}`,
        modelId: m.id,
        boundary: b,
        fromId: U.id,
        toId: W.id,
        caseKind,
        status: "ok",
        components: [],
        need: 0,
        cap: null,
        shortfall: 0,
        final: null,
        multiple: mult,
        containers: null,
        peak: null,
        peakContainers: null,
        peakWorst: null,
        accumulation: 0,
        consumptionRate: rW,
        rU,
        rW,
        rWn,
        setupIntoMin: 0,
        deficit: 0,
        rebuildH: null,
        coverageDays: null,
        isLast,
        notes: [],
      };
      buffers.push(ba);
      if (!(rUn > 0) || !(rWn > 0)) {
        ba.status = "erro";
        ba.notes.push(
          `CT não informado: ${!(rUn > 0) ? `${m.name} na ${U.name}` : `${m.name} na ${W.name}`}.`,
        );
        continue;
      }
      if (caseKind === "campanha-dedicada") {
        const info = maU.perModel[m.id];
        if (!info?.inRotation || info.away == null || info.lot == null) {
          ba.status = "indefinido";
          ba.notes.push(
            `O ${m.name} é contínuo e não tem demanda informada: o tempo que a ${U.name} fica fora dele é desconhecido.`,
          );
          continue;
        }
        const dR = demandRate(m, sc);
        const c = m.kind === "continuo" && dR > 0 ? Math.min(rW, dR) : rW;
        ba.consumptionRate = c;
        const away = info.away;
        const own = info.lotTime;
        const others = maU.rotationTime - own - maU.setupPerRotation / 60;
        const nSetups = maU.rotation.length >= 2 ? maU.rotation.length : 0;
        const need = c * away;
        const cap = info.lot;
        ba.need = need;
        ba.cap = cap;
        ba.components.push({
          key: "ausencia",
          value: need,
          formula: `${fmt1(c)} pcs/h × ${fmtH(away)} (outros lotes ${fmtH(others)} + ${nSetups} setups ${fmtH(maU.setupPerRotation / 60)})`,
        });
        if (cap <= EPS) {
          ba.final = 0;
          ba.notes.push(`Campanha 0: o ${m.name} não é produzido na ${U.name}.`);
          ba.components = [];
          ba.need = 0;
        } else {
          const used = Math.min(cap, need);
          const fin = Math.min(cap, ceilMult(used, mult));
          ba.final = fin;
          if (need > cap + 1e-6) {
            ba.status = "limitado";
            ba.shortfall = need - cap;
          }
          if (fin - used > 1e-6)
            ba.components.push({
              key: "arredondamento",
              value: fin - used,
              formula: mult > 0 ? `até o múltiplo de ${fmt0(mult)} pcs` : "até a peça inteira",
            });
          ba.accumulation = rU > c ? cap * (1 - c / rU) : 0;
          ba.peak = fin + ba.accumulation;
          ba.peakWorst = fin + cap;
        }
      } else {
        let sInto = 0;
        if (maU.role === "dedicada") sInto = Math.max(0, U.setupMin || 0);
        else if (maU.role === "campanha" && maU.rotation.includes(m.id) && maU.rotation.length >= 2) {
          const idx = maU.rotation.indexOf(m.id);
          const pred = maU.rotation[(idx - 1 + maU.rotation.length) % maU.rotation.length];
          sInto = setupCost(U, pred, m.id);
        } else {
          for (const x of maU.members) if (x !== m.id) sInto = Math.max(sInto, setupCost(U, x, m.id));
        }
        ba.setupIntoMin = sInto;
        const setupComp = sInto > 0 ? (rWn * sInto) / 60 : 0;
        if (setupComp > EPS)
          ba.components.push({
            key: "setup",
            value: setupComp,
            formula: `${fmt1(rWn)} pcs/h × ${fmtMin(sInto)} de setup da ${U.name}`,
          });
        const wInfo = maW.perModel[m.id];
        const inRotW = wCamp && !!wInfo?.inRotation;
        let deficit = 0;
        if (inRotW && (isLast || sc.premise === "plena") && rW > rU + EPS && wInfo.lot != null) {
          deficit = wInfo.lot * (1 - rU / rW);
          if (deficit > EPS)
            ba.components.push({
              key: "deficit",
              value: deficit,
              formula: `lote de ${fmt0(wInfo.lot)} pcs × (1 − ${fmt1(rU)} ÷ ${fmt1(rW)})`,
            });
        }
        ba.deficit = deficit;
        const need = setupComp + deficit;
        ba.need = need;
        const fin = ceilMult(need, mult);
        ba.final = fin;
        if (fin - need > 1e-6)
          ba.components.push({
            key: "arredondamento",
            value: fin - need,
            formula: mult > 0 ? `até o múltiplo de ${fmt0(mult)} pcs` : "até a peça inteira",
          });
        ba.peak = fin;
        ba.peakWorst = fin;
      }
      if (ba.final != null) {
        ba.containers = mult > 0 ? Math.max(0, Math.ceil(ba.final / mult - 1e-6)) : null;
        ba.peakContainers = ba.peak != null && mult > 0 ? Math.max(0, Math.ceil(ba.peak / mult - 1e-6)) : null;
        ba.rebuildH = rU > 0 ? ba.final / rU : null;
        ba.coverageDays =
          m.demandPerDay != null && m.demandPerDay > 0 ? ba.final / m.demandPerDay : null;
      }
    }
  }

  const totals = { final: 0, containers: 0, peak: 0, peakContainers: 0, undefinedCount: 0 };
  for (const b of buffers) {
    if (b.final == null) {
      totals.undefinedCount++;
      continue;
    }
    totals.final += b.final;
    totals.containers += b.containers ?? 0;
    totals.peak += b.peak ?? b.final;
    totals.peakContainers += b.peakContainers ?? b.containers ?? 0;
  }

  return { cycleH: cycle, cycleFromCampaigns, bottleneckId, machines, buffers, totals };
}

// ---------- recomendações (regras determinísticas) ----------
export type Priority = "alta" | "media" | "baixa";

export type RecTarget =
  | { kind: "buffer"; key: string }
  | { kind: "machine"; id: string }
  | { kind: "sistema" };

export interface Recommendation {
  id: string;
  priority: Priority;
  target: RecTarget;
  title: string;
  why: string;
  actions: string[];
}

export function bufferCode(sc: Scenario, b: number): string {
  return sc.buffers[b]?.code || `B${b + 1}`;
}

function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

export function recommend(sc: Scenario, an: Analysis): Recommendation[] {
  const recs: Recommendation[] = [];
  const modelName = (id: string) => sc.models.find((m) => m.id === id)?.name ?? id;
  const mach = (id: string) => sc.machines.find((m) => m.id === id);
  const mName = (id: string) => mach(id)?.name ?? id;
  const whatIf = (mut: (s: Scenario) => void): Analysis => {
    const clone: Scenario = JSON.parse(JSON.stringify(sc));
    mut(clone);
    return analyze(clone);
  };
  const findBuf = (a: Analysis, key: string) => a.buffers.find((x) => x.key === key);
  const total = an.totals.final;

  const smedCache: Record<string, Analysis> = {};
  const smed = (machineId: string) => {
    if (!smedCache[machineId])
      smedCache[machineId] = whatIf((s) => {
        const k = s.machines.find((x) => x.id === machineId);
        if (!k) return;
        k.setupMin = k.setupMin * 0.5;
        for (const key of Object.keys(k.setupOverrides)) k.setupOverrides[key] = k.setupOverrides[key] * 0.5;
      });
    return smedCache[machineId];
  };

  // CT faltando / capacidade
  for (const ma of Object.values(an.machines)) {
    for (const id of ma.missingCt)
      recs.push({
        id: `ct-${ma.id}-${id}`,
        priority: "alta",
        target: { kind: "machine", id: ma.id },
        title: `CT não informado: ${modelName(id)} na ${ma.name}`,
        why: "Sem o tempo de ciclo, a taxa da máquina para essa família é zero e os buffers ligados a ela não podem ser calculados.",
        actions: ["Informe o CT em Dados › Máquinas."],
      });
    if (ma.infeasible)
      recs.push({
        id: `cap-${ma.id}`,
        priority: "alta",
        target: { kind: "machine", id: ma.id },
        title: `Capacidade insuficiente na ${ma.name}`,
        why: "A demanda das famílias contínuas sozinha já ocupa toda a máquina, antes de qualquer campanha ou setup.",
        actions: [`Reveja a demanda, o CT ou o OEE da ${ma.name}.`, "Avalie outro roteiro ou uma máquina adicional."],
      });
  }

  // premissa otimista
  if (sc.premise === "planilha") {
    const byW: Record<string, Record<string, { rate: number; models: string[] }>> = {};
    for (const b of an.buffers) {
      if (b.status === "erro") continue;
      const maW = an.machines[b.toId];
      const lotW = maW.perModel[b.modelId]?.lot ?? 0;
      if (maW.role !== "campanha" || b.isLast || !maW.perModel[b.modelId]?.inRotation || !(lotW > 0)) continue;
      if (b.rU < b.rW - EPS) {
        byW[b.toId] = byW[b.toId] ?? {};
        const g = (byW[b.toId][`${b.fromId}|${b.rU.toFixed(3)}`] ??= { rate: b.rU, models: [] });
        g.models.push(modelName(b.modelId));
      }
    }
    const feeders = (wId: string) =>
      listJoin(
        Object.entries(byW[wId]).map(([k, g]) => `${mName(k.split("|")[0])} ${fmt1(g.rate)} pcs/h (${listJoin(g.models)})`),
      );
    const wIds = Object.keys(byW);
    if (wIds.length) {
      const sync = whatIf((s) => (s.premise = "sincronizada"));
      const full = whatIf((s) => (s.premise = "plena"));
      for (const wId of wIds) {
        const after = an.buffers.find((b) => b.fromId === wId && b.final != null);
        const before = an.buffers.find((b) => b.toId === wId && b.final != null);
        const wRate = an.buffers.find((b) => b.fromId === wId)?.rU ?? 0;
        recs.push({
          id: `premissa-${wId}`,
          priority: "alta",
          target: { kind: "machine", id: wId },
          title: `Premissa otimista na ${mName(wId)}`,
          why: `O buffer ${after ? bufferCode(sc, after.boundary) : "seguinte"} é calculado com a ${mName(wId)} a ${fmt1(wRate)} pcs/h, mas o buffer ${before ? bufferCode(sc, before.boundary) : "anterior"} só cobre o setup do fornecedor. Sem estoque de déficit, a ${mName(wId)} anda no ritmo de quem a alimenta: ${feeders(wId)}.`,
          actions: [
            `Sincronizada: total de buffers ${fmt0(sync.totals.final)} pcs (${fmtDelta(sync.totals.final - total)}). A ${mName(wId)} fica mais tempo fora de cada família e os buffers depois dela crescem.`,
            `Velocidade plena: total ${fmt0(full.totals.final)} pcs (${fmtDelta(full.totals.final - total)}). Os buffers antes da ${mName(wId)} passam a guardar o déficit.`,
            "Escolha no seletor Premissa a opção que descreve a operação real.",
          ],
        });
      }
    }
  }

  // modelo ativo com campanha 0
  for (const m of sc.models) {
    if (!m.active || m.kind !== "campanha" || m.campaign > 0) continue;
    const slots = Object.values(an.machines).filter((ma) => ma.role === "campanha" && ma.rotation.includes(m.id) && ma.rotation.length >= 2);
    if (!slots.length) continue;
    const k = (id: string) => mach(id)!;
    const items = slots.map((ma) => {
      const idx = ma.rotation.indexOf(m.id);
      const pred = ma.rotation[(idx - 1 + ma.rotation.length) % ma.rotation.length];
      return `${ma.name} ${fmtMin(setupCost(k(ma.id), pred, m.id))}`;
    });
    const off = whatIf((s) => {
      const x = s.models.find((y) => y.id === m.id);
      if (x) x.active = false;
    });
    recs.push({
      id: `zero-${m.id}`,
      priority: "media",
      target: { kind: "sistema" },
      title: `${m.name} ativo com campanha 0`,
      why: `Ele reserva uma troca por rodada sem produzir (${listJoin(items)}), o que aumenta o tempo em que essas máquinas ficam fora das outras famílias.`,
      actions: [
        `Se o ${m.name} não está em produção, desative-o em Dados › Famílias: total de buffers ${fmt0(total)} → ${fmt0(off.totals.final)} pcs (${fmtDelta(off.totals.final - total)}).`,
        `Se ele vai entrar em produção, informe a campanha real.`,
      ],
    });
  }

  // gargalo
  if (an.bottleneckId && an.cycleFromCampaigns) {
    const ma = an.machines[an.bottleneckId];
    const k = mach(ma.id)!;
    const s = smed(ma.id);
    const o = whatIf((sc2) => {
      const x = sc2.machines.find((y) => y.id === ma.id);
      if (x) x.oee = Math.min(1, x.oee + 0.05);
    });
    const setupShare = ma.load > 0 ? ma.setupTime / ma.load : 0;
    recs.push({
      id: `gargalo-${ma.id}`,
      priority: "baixa",
      target: { kind: "machine", id: ma.id },
      title: `${ma.name} define o ciclo: ${fmtH(an.cycleH)}`,
      why: `Uma rodada completa de campanhas exige da ${ma.name} ${fmtH(ma.productionTime)} de produção e ${fmtH(ma.setupTime)} de setup (${fmtPct(setupShare)} do ciclo). As outras máquinas têm folga dentro desse ciclo.`,
      actions: [
        `SMED na ${ma.name} (−50% no setup): ciclo de ${fmtH(s.cycleH)}.`,
        `OEE da ${ma.name} de ${fmtPct(k.oee)} para ${fmtPct(Math.min(1, k.oee + 0.05))}: ciclo de ${fmtH(o.cycleH)}.`,
        `Por ser o gargalo, a ${ma.name} não deve ser desacelerada para sincronizar: melhore quem a alimenta.`,
      ],
    });
  }

  // sequência e utilização
  for (const ma of Object.values(an.machines)) {
    if (ma.role === "campanha" && !ma.uniformSetups && ma.rotation.length >= 3) {
      const saving = ma.setupListOrder - ma.setupPerRotation;
      if (saving >= 5 && saving >= 0.05 * ma.setupListOrder)
        recs.push({
          id: `seq-${ma.id}`,
          priority: "media",
          target: { kind: "machine", id: ma.id },
          title: `Sequência de menor setup na ${ma.name}`,
          why: `Na ordem da lista de famílias a rodada soma ${fmtMin(ma.setupListOrder)} de setup; a melhor sequência soma ${fmtMin(ma.setupPerRotation)} (${fmtPct(saving / ma.setupListOrder)} a menos).`,
          actions: [
            `Programe a ${ma.name} na sequência ${ma.rotation.map(modelName).join(" → ")}.`,
            ...(ma.setupWorst != null ? [`A pior sequência possível soma ${fmtMin(ma.setupWorst)}.`] : []),
          ],
        });
    }
    if (!ma.isBottleneck && ma.util >= sc.maxUtil && ma.members.length)
      recs.push({
        id: `util-${ma.id}`,
        priority: "media",
        target: { kind: "machine", id: ma.id },
        title: `Pouca folga na ${ma.name} (${fmtPct(ma.util)} do ciclo)`,
        why: `Acima da utilização máxima de planejamento (${fmtPct(sc.maxUtil)}): não há espaço para trocas extras ou para recuperar paradas.`,
        actions: [`Reduza setup ou CT da ${ma.name} antes de diminuir lotes.`, "Avalie dividir a carga com outra máquina."],
      });
  }

  // melhor divisão de lote por máquina de campanha (para picos físicos)
  const splitCache: Record<string, { n: number; an: Analysis } | null> = {};
  const bestSplit = (uId: string) => {
    if (uId in splitCache) return splitCache[uId];
    const base = an.machines[uId];
    const limitedBefore = an.buffers.filter((b) => b.fromId === uId && b.status === "limitado").length;
    const peakOf = (a: Analysis) =>
      a.buffers.filter((b) => b.fromId === uId && b.peak != null).reduce((s, b) => s + (b.peak ?? 0), 0);
    let best: { n: number; an: Analysis } | null = null;
    let bestPeak = peakOf(an);
    for (let n = base.lotsPerCycle + 1; n <= base.lotsPerCycle + 3; n++) {
      const a = whatIf((s) => {
        const k = s.machines.find((x) => x.id === uId);
        if (k) k.lotsPerCycle = n;
      });
      const ma = a.machines[uId];
      if (ma.util > sc.maxUtil || a.cycleH > an.cycleH + 1e-6) break;
      const lim = a.buffers.filter((b) => b.fromId === uId && b.status === "limitado").length;
      if (lim > limitedBefore) continue;
      const p = peakOf(a);
      if (p < bestPeak - 1e-6) {
        bestPeak = p;
        best = { n, an: a };
      }
    }
    splitCache[uId] = best;
    return best;
  };

  // regras por buffer
  for (const b of an.buffers) {
    const m = sc.models.find((x) => x.id === b.modelId)!;
    const code = bufferCode(sc, b.boundary);
    const tag = `${code} · ${m.name}`;
    const U = mName(b.fromId);
    const W = mName(b.toId);
    const target: RecTarget = { kind: "buffer", key: b.key };
    const maU = an.machines[b.fromId];
    const maW = an.machines[b.toId];

    if (b.status === "erro") continue;

    if (b.status === "indefinido") {
      const pos = routePositions(sc, m.id);
      const rates = pos.map((p) => rateOf(mach(p.machineId)!, m.id)).filter((r) => r > 0);
      const pace = rates.length ? Math.min(...rates) : 0;
      const sharedNames = pos.map((p) => an.machines[p.machineId]).filter((x) => x.role === "campanha").map((x) => x.name);
      const actions = [`Informe a demanda do ${m.name} (pcs/dia) em Dados › Famílias.`];
      if (pace > 0) {
        const guess = whatIf((s) => {
          const x = s.models.find((y) => y.id === m.id);
          if (x) x.demandPerDay = Math.round(pace * s.hoursPerDay);
        });
        actions.push(
          `Referência: no ritmo máximo do fluxo (${fmt1(pace)} pcs/h, ${fmt0(pace * sc.hoursPerDay)} pcs/dia), o total de buffers iria de ${fmt0(total)} para ${fmt0(guess.totals.final)} pcs e o ${code} do ${m.name} seria ${fmt0(findBuf(guess, b.key)?.final ?? 0)} pcs.`,
        );
      }
      recs.push({
        id: `indef-${b.key}`,
        priority: "alta",
        target,
        title: `${tag}: buffer indefinido`,
        why: `O ${m.name} é contínuo, mas passa por ${listJoin(sharedNames)}, que rodam campanhas de outras famílias. Sem a demanda dele, o tempo que essas máquinas dedicam ao ${m.name} fica fora do ciclo: este buffer não pode ser calculado e os buffers das outras famílias que dependem da ausência dessas máquinas podem estar subestimados.`,
        actions,
      });
      continue;
    }

    if (b.status === "limitado" && b.cap != null) {
      const others = maW.members.filter((id) => id !== m.id).map(modelName);
      const mitigated = others.length > 0;
      const s = smed(b.fromId);
      const sb = findBuf(s, b.key);
      const away = maU.perModel[m.id]?.away ?? 0;
      recs.push({
        id: `lim-${b.key}`,
        priority: mitigated ? "media" : "alta",
        target,
        title: `${tag}: a campanha não cobre a ausência da ${U}`,
        why: `A ${U} fica ${fmtH(away)} fora do ${m.name} a cada rodada. A ${W} consome ${fmt1(b.consumptionRate)} pcs/h e precisaria de ${fmt0(b.need)} pcs, mas o lote é de ${fmt0(b.cap)}: falta material por ~${fmtH(b.shortfall / b.consumptionRate)} por rodada.${mitigated ? ` A ${W} também roda ${listJoin(others)} e pode usar esse intervalo.` : ""}`,
        actions: [
          `Aumentar a campanha do ${m.name} para ao menos ${fmt0(ceilMult(b.need, b.multiple))} pcs.`,
          ...(sb ? [`SMED na ${U} (−50% no setup): a necessidade cai para ${fmt0(sb.need)} pcs.`] : []),
          `Lotes menores das outras famílias na ${U} encurtam a ausência, se ela tiver folga (${fmtPct(maU.util)} do ciclo hoje).`,
        ],
      });
    }

    if (b.caseKind === "campanha-dedicada" && b.final != null && b.peak != null && b.final > 0) {
      const pc = b.peakContainers ?? 0;
      const fc = b.containers ?? 0;
      if (b.peak >= 1.5 * b.final && (b.multiple <= 0 || pc - fc >= 3)) {
        const split = bestSplit(b.fromId);
        const sb = split ? findBuf(split.an, b.key) : undefined;
        const lot = b.cap ?? 0;
        const actions: string[] = [];
        if (split && sb && sb.peak != null)
          actions.push(
            `Dividir a campanha na ${U} em ${split.n} lotes por ciclo: pico de ~${fmt0(sb.peak)} pcs${sb.peakContainers != null ? ` (${plural(sb.peakContainers, "contenedor", "contenedores")})` : ""}; carga da ${U} de ${fmtPct(maU.util)} para ${fmtPct(split.an.machines[b.fromId].util)} do ciclo.`,
          );
        else
          actions.push(`A ${U} não tem folga para trocas extras (${fmtPct(maU.util)} do ciclo): reduza o setup antes de dividir o lote.`);
        actions.push(`Liberar o lote da ${U} pelo consumo da ${W} (kanban de produção), em vez de entregar a campanha inteira de uma vez.`);
        recs.push({
          id: `pico-${b.key}`,
          priority: "media",
          target,
          title: `${tag}: pico físico de ${b.multiple > 0 ? plural(pc, "contenedor", "contenedores") : `${fmt0(b.peak)} pcs`}`,
          why: `A ${U} entrega o lote de ${fmt0(lot)} pcs a ${fmt1(b.rU)} pcs/h enquanto a ${W} consome ${fmt1(b.consumptionRate)} pcs/h: acumulam ~${fmt0(b.accumulation)} pcs no fim do lote. O buffer calculado (${fmt0(b.final)} pcs) é o mínimo para a ${W} não parar; o espaço físico precisa comportar ~${fmt0(b.peak)} pcs, ou ${fmt0(b.peakWorst ?? b.peak)} se a ${W} estiver parada durante o lote.`,
          actions,
        });
      }
    }

    if (b.deficit > EPS && b.final != null && b.final > 0) {
      const share = b.deficit / b.final;
      const kU = mach(b.fromId)!;
      const ctNeeded = b.rW > 0 ? (3600 * kU.oee) / b.rW : 0;
      const ctNow = kU.ct[m.id] ?? 0;
      const wInfo = maW.perModel[m.id];
      const awayW = wInfo?.away ?? 0;
      const canRebuild = b.rU * awayW >= b.deficit - EPS;
      const actions = [
        `Balancear a ${U}: CT de ${fmt1(ctNow)} s para ${fmt1(ctNeeded)} s (ou OEE equivalente) elimina o déficit.`,
      ];
      if (maW.isBottleneck)
        actions.push(`A ${W} é o gargalo: não reduza a velocidade dela. O foco é a ${U}.`);
      else actions.push(`Rodar a ${W} no ritmo da ${U} durante o ${m.name} elimina o déficit (a ${W} tem folga).`);
      actions.push(`Cada −10% na campanha da ${W} reduz o déficit em ${fmt0(b.deficit * 0.1)} pcs${maW.isBottleneck ? ", mas aumenta as trocas no gargalo" : ""}.`);
      recs.push({
        id: `def-${b.key}`,
        priority: canRebuild ? "media" : "alta",
        target,
        title: `${tag}: ${W} ${fmtPct(b.rW / b.rU - 1)} mais rápida que a ${U}`,
        why: `Para a campanha de ${fmt0(wInfo?.lot ?? 0)} pcs rodar sem parar, o buffer precisa começar com ${fmt0(b.deficit)} pcs de déficit (${fmtPct(share)} do buffer). ${canRebuild ? `A ${U} tem ${fmtH(awayW)} entre campanhas da ${W} para recompor.` : `A ${U} só consegue produzir ${fmt0(b.rU * awayW)} pcs entre campanhas da ${W}: não recompõe o buffer a tempo.`}`,
        actions,
      });
    }

    const setupComp = b.components.find((c) => c.key === "setup");
    if (setupComp && b.final != null && b.final > 0 && setupComp.value / b.final >= 0.4) {
      const s = smed(b.fromId);
      const sb = findBuf(s, b.key);
      const rounding = b.components.find((c) => c.key === "arredondamento");
      const actions: string[] = [];
      if (sb && sb.final != null)
        actions.push(
          `SMED na ${U} (−50% no setup): ${fmt0(sb.final)} pcs${sb.containers != null ? ` (${plural(sb.containers, "contenedor", "contenedores")})` : ""}.`,
        );
      if (maU.role === "dedicada")
        actions.push(`A ${U} só roda o ${m.name} neste fluxo: se ela não troca de produto, esta proteção não é necessária. Confirme se atende outras linhas.`);
      if (rounding && b.multiple > 0 && rounding.value >= 0.3 * b.final) {
        const half = Math.max(1, Math.round(b.multiple / 2));
        actions.push(
          `O contenedor de ${fmt0(b.multiple)} pcs acrescenta ${fmt0(rounding.value)} pcs; com ${fmt0(half)} pcs por contenedor o buffer seria ${fmt0(ceilMult(b.need, half))} pcs.`,
        );
      }
      recs.push({
        id: `setup-${b.key}`,
        priority: "baixa",
        target,
        title: `${tag}: proteção do setup da ${U}`,
        why: `Enquanto a ${U} troca para o ${m.name} (${fmtMin(b.setupIntoMin)}), a ${W} consome ${fmt1(b.rWn)} pcs/h: ${fmt0(setupComp.value)} pcs, ${fmtPct(setupComp.value / b.final)} do buffer.`,
        actions,
      });
    }

    if (b.caseKind === "dedicada-dedicada") {
      const rUn = b.rU;
      const rWn = b.rW;
      if (rWn > rUn * 1.1)
        recs.push({
          id: `fluxo-${b.key}`,
          priority: "baixa",
          target,
          title: `${tag}: diferença de ritmo no fluxo contínuo`,
          why: `A ${W} (${fmt1(rWn)} pcs/h) é mais rápida que a ${U} (${fmt1(rUn)} pcs/h) e fica ${fmtPct(1 - rUn / rWn)} do tempo esperando. Estoque não resolve diferença de ritmo.`,
          actions: [
            `Balancear: CT da ${U} para ${fmt1((3600 * (mach(b.fromId)?.oee ?? 0)) / rWn)} s, ou alocar o tempo livre da ${W} a outra tarefa.`,
            "Mantenha 1 contenedor entre as duas para absorver microparadas.",
          ],
        });
      else if (rUn > rWn * 1.1)
        recs.push({
          id: `fluxo-${b.key}`,
          priority: "baixa",
          target,
          title: `${tag}: fornecedor mais rápido no fluxo contínuo`,
          why: `A ${U} (${fmt1(rUn)} pcs/h) é mais rápida que a ${W} (${fmt1(rWn)} pcs/h): sem limite, o estoque cresce sem parar.`,
          actions: ["Limite o buffer com kanban (1 a 2 contenedores) e use a folga da máquina em outra tarefa."],
        });
    }
  }

  // demanda x campanhas (EPEI), quando a demanda for informada
  const epeiParts: { name: string; epei: number; id: string }[] = [];
  for (const ma of Object.values(an.machines)) {
    if (ma.role !== "campanha" || ma.rotation.length < 2) continue;
    const ms = ma.rotation.map((id) => sc.models.find((x) => x.id === id)!);
    if (!ms.every((x) => demandRate(x, sc) > 0)) continue;
    const rho = ma.rotation.reduce((s, id) => {
      const r = ma.perModel[id].effRate;
      const x = sc.models.find((y) => y.id === id)!;
      return s + (r > 0 ? demandRate(x, sc) / r : 0);
    }, 0);
    const S = ma.setupPerRotation / 60;
    const epei = sc.maxUtil > rho ? S / (sc.maxUtil - rho) : Infinity;
    epeiParts.push({ name: ma.name, epei, id: ma.id });
  }
  if (epeiParts.length) {
    const worst = epeiParts.reduce((a, c) => (c.epei > a.epei ? c : a));
    if (!Number.isFinite(worst.epei)) {
      recs.push({
        id: "epei-inviavel",
        priority: "alta",
        target: { kind: "machine", id: worst.id },
        title: `Demanda acima da capacidade da ${worst.name}`,
        why: `Com utilização máxima de ${fmtPct(sc.maxUtil)}, a demanda informada não deixa tempo para nenhuma troca na ${worst.name}.`,
        actions: [`Reveja CT/OEE da ${worst.name}, a demanda ou a utilização máxima.`],
      });
    } else {
      const lines: string[] = [];
      let below = false;
      let above = 0;
      const campaignModels = sc.models.filter((x) => x.active && x.kind === "campanha" && demandRate(x, sc) > 0);
      for (const x of campaignModels) {
        const qmin = demandRate(x, sc) * worst.epei;
        if (x.campaign < qmin - 1e-6) below = true;
        if (x.campaign > 1.5 * qmin) above++;
        lines.push(`${x.name}: mínima ${fmt0(qmin)} pcs (hoje ${fmt0(x.campaign)})`);
      }
      const resized = whatIf((s) => {
        for (const x of s.models) {
          if (!x.active || x.kind !== "campanha" || !(demandRate(x, s) > 0)) continue;
          x.campaign = Math.ceil(demandRate(x, s) * worst.epei * 1.1);
        }
      });
      recs.push({
        id: "epei",
        priority: below ? "alta" : above > 0 ? "media" : "baixa",
        target: { kind: "machine", id: worst.id },
        title: `Campanhas x demanda: ciclo mínimo de ${fmtH(worst.epei)}`,
        why: `Com a demanda informada e utilização máxima de ${fmtPct(sc.maxUtil)}, a ${worst.name} precisa de ao menos ${fmtH(worst.epei)} entre visitas à mesma família (EPEI). ${listJoin(lines)}.`,
        actions: [
          below
            ? "Campanhas abaixo da mínima: a máquina não dá conta das trocas. Aumente-as ou reduza o setup."
            : `Campanhas com 10% de folga sobre a mínima levariam o total de buffers de ${fmt0(total)} para ${fmt0(resized.totals.final)} pcs.`,
          "Cada redução de setup na máquina que define o EPEI permite campanhas proporcionalmente menores.",
        ],
      });
    }
  }

  const order: Record<Priority, number> = { alta: 0, media: 1, baixa: 2 };
  return recs.sort((a, b) => order[a.priority] - order[b.priority]);
}

// ---------- dados: célula da jaqueta (Jacket Buffer Simulator v3) ----------
export const JACKET: Scenario = {
  name: "Célula da jaqueta",
  stages: [
    { id: "s0", name: "Upstream" },
    { id: "s1", name: "SD75" },
    { id: "s2", name: "Feeder" },
    { id: "s3", name: "MF" },
  ],
  buffers: [
    { code: "A", name: "Antes SD75" },
    { code: "B", name: "Após SD75" },
    { code: "C", name: "Antes MF" },
  ],
  models: [
    { id: "m281", name: "281", active: true, kind: "continuo", campaign: 0, demandPerDay: null },
    { id: "m358", name: "358", active: true, kind: "campanha", campaign: 1350, demandPerDay: null },
    { id: "m363ro", name: "363 RO", active: true, kind: "campanha", campaign: 780, demandPerDay: null },
    { id: "m363rt", name: "363 RT", active: true, kind: "campanha", campaign: 450, demandPerDay: null },
    { id: "mf1h", name: "F1H", active: true, kind: "campanha", campaign: 0, demandPerDay: null },
  ],
  machines: [
    { id: "sd80", name: "SD80", oee: 0.85, setupMin: 30, lotsPerCycle: 1, stations: 2, ct: { m281: 24, m358: 22, m363ro: 22 }, setupOverrides: {} },
    { id: "sd81", name: "SD81", oee: 0.85, setupMin: 30, lotsPerCycle: 1, ct: { m363rt: 49, mf1h: 28 }, setupOverrides: {} },
    { id: "sd239", name: "SD239", oee: 0.85, setupMin: 30, lotsPerCycle: 1, ct: { mf1h: 42 }, setupOverrides: {} },
    { id: "sd75", name: "SD75", oee: 0.85, setupMin: 30, lotsPerCycle: 1, ct: { m281: 14, m358: 14, m363ro: 14, m363rt: 14, mf1h: 14 }, setupOverrides: {} },
    { id: "sd217", name: "SD217", oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: { m281: 50 }, setupOverrides: {} },
    { id: "sd76", name: "SD76", oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: { m358: 65 }, setupOverrides: {} },
    { id: "sd190", name: "SD190", oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: { m363ro: 65, m363rt: 65 }, setupOverrides: {} },
    { id: "sd220", name: "SD220", oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: { mf1h: 24 }, setupOverrides: {}, note: "CT destacado em amarelo na planilha v3." },
    { id: "mf281", name: "MF281", oee: 0.85, setupMin: 15, lotsPerCycle: 1, ct: { m281: 42 }, setupOverrides: {} },
    { id: "mfsh", name: "MF Shared", oee: 0.85, setupMin: 15, lotsPerCycle: 1, ct: { m358: 50, m363ro: 50, m363rt: 50, mf1h: 50 }, setupOverrides: {} },
  ],
  routes: {
    m281: ["sd80", "sd75", "sd217", "mf281"],
    m358: ["sd80", "sd75", "sd76", "mfsh"],
    m363ro: ["sd80", "sd75", "sd190", "mfsh"],
    m363rt: ["sd81", "sd75", "sd190", "mfsh"],
    mf1h: ["sd239", "sd75", "sd220", "mfsh"],
  },
  multiples: {
    m281: [84, 84, 135],
    m358: [84, 84, 135],
    m363ro: [84, 84, 90],
    m363rt: [84, 84, 90],
    mf1h: [84, 84, 84],
  },
  premise: "planilha",
  hoursPerDay: 22.5,
  maxUtil: 0.85,
};

// Resultado original da planilha v3 (seção 4), por modelo e código de buffer.
export const V3_REFERENCE: Record<string, number | "N/A"> = {
  "m281|A": 168,
  "m281|B": "N/A",
  "m281|C": "N/A",
  "m358|A": 168,
  "m358|B": 420,
  "m358|C": 405,
  "m363ro|A": 168,
  "m363ro|B": 504,
  "m363ro|C": 180,
  "m363rt|A": 168,
  "m363rt|B": 450,
  "m363rt|C": 180,
  "mf1h|A": 168,
  "mf1h|B": 0,
  "mf1h|C": 0,
};

