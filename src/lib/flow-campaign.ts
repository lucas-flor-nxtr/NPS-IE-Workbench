// Campanha puxada pela montagem final e análises "e se" (troca e CT). Genérico: não depende de
// nenhuma máquina ou produto; usa só o roteiro, CT, OEE, trocas e demanda do cenário.
import { routePositions, setupCost, type Scenario } from "./buffer-engine";
import { analyzeFlow, machineRate, type FlowAnalysis } from "./flow-engine";
import { NUM_LOCALE } from "./lang";

const ceilTo = (x: number, m: number) => (m > 0 ? Math.ceil(x / m - 1e-6) * m : Math.ceil(x - 1e-6));

export interface CampaignOther {
  modelId: string;
  machineId: string;
  pcs: number; // estoque a antecipar
  boxes: number | null;
  boundary: number | null; // índice do buffer onde fica (null = produto acabado)
  where: string; // buffer onde fica ("B · Após SD75") ou produto acabado
}

export interface CampaignStep {
  machineId: string;
  name: string;
  rate: number; // pcs/h dedicada à campanha
  setupH: number; // troca para entrar na campanha
  runStart: number; // h relativas ao fim da campanha (negativas)
  runEnd: number;
  prepH: number; // horas de linha para antecipar os outros modelos (usando a folga)
  prepStart: number;
  slackFrac: number; // tempo livre por hora de linha quando a máquina pula trocas (lotes maiores)
  skippedSetups: number; // rodadas de troca puladas para antecipar o estoque
  preStockPcs: number; // peças da campanha no buffer ANTES desta máquina para ela poder começar
  preStockBoxes: number | null;
  peakPcs: number; // maior acúmulo de peças da campanha no buffer antes desta máquina
  peakBoxes: number | null;
  bufferLabel: string | null;
  boundary: number | null; // índice do buffer antes desta máquina (null = primeira etapa)
  others: CampaignOther[];
  issue: string | null;
}

export interface CampaignPlan {
  ok: boolean;
  issue: string | null;
  qty: number;
  steps: CampaignStep[];
  leadH: number; // começar a preparar X h de linha antes do fim
  leadDays: number;
  driverId: string | null; // máquina que define o início
  triggerBoxes: number | null; // gatilho da montagem final
  triggerPcs: number;
}

export function planCampaign(sc: Scenario, fa: FlowAnalysis, modelId: string, qty: number): CampaignPlan {
  const H = fa.hoursPerDay;
  const empty: CampaignPlan = { ok: false, issue: null, qty, steps: [], leadH: 0, leadDays: 0, driverId: null, triggerBoxes: null, triggerPcs: 0 };
  if (!(qty > 0)) return { ...empty, issue: "Informe a quantidade da campanha." };
  const route = routePositions(sc, modelId);
  if (!route.length) return { ...empty, issue: "A família não tem roteiro na aba Fluxo." };
  const defs = Object.fromEntries(sc.machines.map((k) => [k.id, k]));
  const bufName = (bd: number) => `${sc.buffers[bd]?.code ?? ""} · ${sc.buffers[bd]?.name ?? ""}`.trim();
  const steps: CampaignStep[] = route.map((pos) => {
    const k = defs[pos.machineId];
    const p = fa.machines[pos.machineId];
    const rate = k ? machineRate(k, modelId) : 0;
    const others = (p?.members ?? []).filter((o) => o !== modelId);
    const setupMin = others.length ? Math.max(...others.map((o) => setupCost(k, o, modelId))) : 0;
    const extra = p?.extraAvailH ?? 0;
    // Para antecipar estoque a máquina roda lotes maiores e pula trocas: o tempo de troca vira produção.
    const slack = p ? Math.max(0, H + extra - p.loadH) : 0;
    return {
      machineId: pos.machineId,
      name: k?.name ?? pos.machineId,
      rate,
      setupH: setupMin / 60,
      runStart: 0,
      runEnd: 0,
      prepH: 0,
      prepStart: 0,
      slackFrac: slack / H,
      skippedSetups: 0,
      preStockPcs: 0,
      preStockBoxes: null,
      peakPcs: 0,
      peakBoxes: null,
      bufferLabel: pos.stage > 0 ? bufName(pos.stage - 1) : null,
      boundary: pos.stage > 0 ? pos.stage - 1 : null,
      others: [],
      issue: rate > 0 ? null : "sem CT para esta família",
    };
  });
  if (steps.some((s) => !(s.rate > 0))) return { ...empty, steps, issue: "Falta CT da família em alguma máquina do roteiro." };

  // programação de trás para a frente: a última máquina termina em 0
  const n = steps.length;
  const last = steps[n - 1];
  last.runEnd = 0;
  last.runStart = -qty / last.rate;
  for (let i = n - 2; i >= 0; i--) {
    const up = steps[i];
    const dn = steps[i + 1];
    const mult = Math.max(0, sc.multiples[modelId]?.[route[i + 1].stage - 1] ?? 0);
    // estoque de partida no buffer entre up e dn: só a diferença de velocidade (ou 1 caixa)
    const pre = up.rate < dn.rate ? qty * (1 - up.rate / dn.rate) : Math.min(qty, mult > 0 ? mult : 1);
    up.runStart = dn.runStart - pre / up.rate;
    up.runEnd = up.runStart + qty / up.rate;
    dn.preStockPcs = pre;
    dn.preStockBoxes = mult > 0 ? Math.ceil(pre / mult - 1e-6) : null;
    // maior acúmulo da campanha nesse buffer: no fim da produção da anterior
    const consumed = dn.rate * Math.max(0, up.runEnd - dn.runStart);
    const peak = Math.max(pre, qty - Math.min(qty, consumed));
    dn.peakPcs = peak;
    dn.peakBoxes = mult > 0 ? Math.ceil(peak / mult - 1e-6) : null;
  }

  // estoque dos outros modelos que as montagens continuam puxando enquanto a máquina está na campanha
  for (const s of steps) {
    const p = fa.machines[s.machineId];
    if (!p) continue;
    const dedicatedH = s.setupH * 2 + (s.runEnd - s.runStart);
    let need = 0;
    for (const o of p.members) {
      if (o === modelId) continue;
      const d = fa.demandRate[o] ?? 0;
      if (!(d > 0)) continue;
      const pcs = d * dedicatedH;
      const oRoute = routePositions(sc, o);
      const idx = oRoute.findIndex((x) => x.machineId === s.machineId);
      const isLast = idx === oRoute.length - 1;
      const bd = isLast ? -1 : oRoute[idx + 1].stage - 1;
      const mult = bd >= 0 ? Math.max(0, sc.multiples[o]?.[bd] ?? 0) : 0;
      s.others.push({
        modelId: o,
        machineId: s.machineId,
        pcs: bd >= 0 ? ceilTo(pcs, mult) : pcs,
        boxes: mult > 0 ? Math.ceil(pcs / mult - 1e-6) : null,
        boundary: bd >= 0 ? bd : null,
        where: bd >= 0 ? bufName(bd) : "produto acabado (cliente)",
      });
      need += pcs / (p.rates[o] || Infinity);
    }
    if (need > 0) {
      if (!(s.slackFrac > 1e-6)) s.issue = "sem capacidade para antecipar as outras famílias, mesmo sem trocas";
      s.prepH = s.slackFrac > 1e-6 ? need / s.slackFrac : Infinity;
      if (p.cyclic && p.cycleH > 0 && Number.isFinite(s.prepH)) s.skippedSetups = Math.ceil(s.prepH / p.cycleH - 1e-9);
    }
    s.prepStart = s.runStart - s.setupH - s.prepH;
  }

  let earliest = 0;
  let driverId: string | null = null;
  for (const s of steps)
    if (s.prepStart < earliest) {
      earliest = s.prepStart;
      driverId = s.machineId;
    }
  const ok = steps.every((s) => !s.issue);
  return {
    ok,
    issue: ok ? null : "Alguma máquina não tem capacidade para antecipar o estoque das outras famílias, mesmo sem trocas.",
    qty,
    steps,
    leadH: -earliest,
    leadDays: -earliest / H,
    driverId,
    triggerBoxes: last.preStockBoxes,
    triggerPcs: last.preStockPcs,
  };
}

/** O que a campanha pede de cada buffer, comparado com o que o estudo já dimensionou. */
export interface CampaignBufferRow {
  boundary: number;
  label: string; // "B · Após SD75"
  modelId: string;
  isCampaignModel: boolean;
  needPcs: number; // estoque do modelo durante a campanha
  needBoxes: number | null;
  sizedPcs: number; // capacidade já dimensionada para o modelo nesse buffer
  sizedBoxes: number | null;
  extraPcs: number; // o que passa do dimensionado (0 = cabe)
  extraBoxes: number | null;
}

export function campaignBuffers(sc: Scenario, fa: FlowAnalysis, plan: CampaignPlan, modelId: string): CampaignBufferRow[] {
  const rows: CampaignBufferRow[] = [];
  const label = (bd: number) => `${sc.buffers[bd]?.code ?? ""} · ${sc.buffers[bd]?.name ?? ""}`.trim();
  const add = (bd: number, m: string, needPcs: number, isCampaignModel: boolean) => {
    const mult = Math.max(0, sc.multiples[m]?.[bd] ?? 0);
    const sizedPcs = fa.buffers.find((b) => b.key === `${m}|${bd}`)?.capacityPcs ?? 0;
    const extraPcs = Math.max(0, needPcs - sizedPcs);
    const dup = rows.findIndex((r) => r.boundary === bd && r.modelId === m);
    if (dup >= 0 && rows[dup].needPcs >= needPcs) return;
    if (dup >= 0) rows.splice(dup, 1);
    rows.push({
      boundary: bd,
      label: label(bd),
      modelId: m,
      isCampaignModel,
      needPcs,
      needBoxes: mult > 0 ? Math.ceil(needPcs / mult - 1e-6) : null,
      sizedPcs,
      sizedBoxes: mult > 0 ? Math.round(sizedPcs / mult) : null,
      extraPcs,
      extraBoxes: mult > 0 ? Math.ceil(extraPcs / mult - 1e-6) : null,
    });
  };
  for (const s of plan.steps) {
    if (s.boundary != null && s.peakPcs > 0) add(s.boundary, modelId, s.peakPcs, true);
    for (const o of s.others) if (o.boundary != null) add(o.boundary, o.modelId, o.pcs, false);
  }
  return rows;
}

// ---------- análises "e se" ----------
export interface WhatIf {
  baseBoxes: number;
  basePcs: number; // estoque necessário somado dos buffers, sem arredondar a caixas
  smed: { pct: number; boxes: number }[]; // redução da troca em todas as máquinas
  // saved = caixas economizadas; savedPcs = peças economizadas (sem arredondar a caixas, por isso mostra
  // melhorias menores que uma caixa)
  opportunities: { machineId: string; name: string; action: string; saved: number; savedPcs: number }[];
}

const boxesOf = (fa: FlowAnalysis) => (fa.feasible ? fa.totals.containers : NaN);
/** Estoque necessário somado de todos os buffers, em peças, sem arredondar a contenedor. */
const pcsOf = (fa: FlowAnalysis) => (fa.feasible ? fa.supermarkets.reduce((a, s) => a + s.sumOfPeaks, 0) : NaN);

export function whatIf(sc: Scenario, fa: FlowAnalysis): WhatIf {
  const baseBoxes = boxesOf(fa);
  const basePcs = pcsOf(fa);
  const ids = sc.machines.map((k) => k.id);
  const smed = [0, 25, 50, 75].map((pct) => ({
    pct,
    boxes: pct === 0 ? baseBoxes : boxesOf(analyzeFlow(sc, { setupFactor: Object.fromEntries(ids.map((id) => [id, 1 - pct / 100])) })),
  }));
  const opportunities: WhatIf["opportunities"] = [];
  for (const p of Object.values(fa.machines)) {
    if (!p.members.length) continue;
    if (p.cyclic) {
      const r = analyzeFlow(sc, { setupFactor: { [p.id]: 0.5 } });
      opportunities.push({ machineId: p.id, name: p.name, action: "Troca −50%", saved: baseBoxes - boxesOf(r), savedPcs: basePcs - pcsOf(r) });
    }
    const c = analyzeFlow(sc, { ctFactor: { [p.id]: 0.9 } });
    opportunities.push({ machineId: p.id, name: p.name, action: "CT −10%", saved: baseBoxes - boxesOf(c), savedPcs: basePcs - pcsOf(c) });
  }
  opportunities.sort((a, b) => (b.savedPcs || 0) - (a.savedPcs || 0));
  return { baseBoxes, basePcs, smed, opportunities: opportunities.filter((o) => Number.isFinite(o.savedPcs) && o.savedPcs >= 1) };
}

// ---------- curvas por máquina e por quantidade de campanha ----------
export interface CurvePoint {
  label: string; // tempo real (ex.: "2,5 min", "28,8 s")
  pct: string; // variação (ex.: "−50%")
  value: number | null; // estoque necessário somado, em peças sem arredondar; null = sem capacidade
  boxes: number | null; // o mesmo estoque em caixas (null = sem capacidade ou sem pcs/caixa)
  today: boolean;
}
export interface Curve {
  unit: "pcs";
  points: CurvePoint[];
}
// Em peças sem arredondar: o arredondamento a caixas inteiras (mínimo de 1 caixa por modelo) esconde as melhorias pequenas.
const sizeOf = (fa: FlowAnalysis) => (!fa.feasible ? null : Math.round(fa.supermarkets.reduce((a, s) => a + s.sumOfPeaks, 0)));
const boxesNow = (fa: FlowAnalysis) => (!fa.feasible || !(fa.totals.containers > 0) ? null : fa.totals.containers);

const fmtNum = (v: number) => (Math.round(v * 10) / 10).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 1 });
const rangeTxt = (vals: number[], f: number, unit: string) => {
  if (!vals.length) return "—";
  const lo = Math.min(...vals) * f;
  const hi = Math.max(...vals) * f;
  return Math.abs(hi - lo) < 0.05 ? `${fmtNum(lo)} ${unit}` : `${fmtNum(lo)}–${fmtNum(hi)} ${unit}`;
};

/** Estoque necessário nos buffers variando a troca ou o CT de uma única máquina, com os tempos reais. */
export function machineCurve(sc: Scenario, fa: FlowAnalysis, machineId: string, kind: "troca" | "ct"): Curve {
  const k = sc.machines.find((x) => x.id === machineId);
  const members = fa.machines[machineId]?.members ?? [];
  const setups: number[] = [];
  if (k) for (const a of members) for (const b of members) if (a !== b) setups.push(setupCost(k, a, b));
  const cts = k ? members.map((m) => k.ct[m]).filter((x): x is number => x != null && x > 0) : [];
  const steps = kind === "troca" ? [0, 25, 50, 75, 100] : [-20, -10, 0, 10, 20];
  const points = steps.map((pct) => {
    const today = pct === 0;
    const r = today
      ? fa
      : analyzeFlow(sc, kind === "troca" ? { setupFactor: { [machineId]: 1 - pct / 100 } } : { ctFactor: { [machineId]: 1 + pct / 100 } });
    const f = kind === "troca" ? 1 - pct / 100 : 1 + pct / 100;
    const label = kind === "troca" ? rangeTxt(setups.length ? setups : [k?.setupMin ?? 0], f, "min") : rangeTxt(cts, f, "s");
    const pctTxt = today ? "Hoje" : kind === "troca" ? (pct === 100 ? "Sem troca" : `−${pct}%`) : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`;
    return { label, pct: pctTxt, value: sizeOf(r), boxes: boxesNow(r), today };
  });
  return { unit: "pcs", points };
}

export interface CampaignCurvePoint {
  qty: number;
  stock: number | null; // estoque antecipado dos outros modelos
  leadH: number | null;
  today: boolean;
}
/** Estoque antecipado dos outros modelos e prazo, variando a quantidade da campanha. */
export function campaignCurve(sc: Scenario, fa: FlowAnalysis, modelId: string, qty: number): { unit: "caixas" | "pcs"; points: CampaignCurvePoint[] } {
  const base = planCampaign(sc, fa, modelId, qty);
  const others = base.steps.flatMap((s) => s.others);
  const unit = others.length && others.every((o) => o.boxes != null) ? "caixas" : "pcs";
  const qs = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((f) => Math.max(1, Math.round(qty * f)));
  const points = qs.map((q, i) => {
    const p = i === 3 ? base : planCampaign(sc, fa, modelId, q);
    const o = p.steps.flatMap((s) => s.others);
    const stock = unit === "caixas" ? o.reduce((a, x) => a + (x.boxes ?? 0), 0) : Math.round(o.reduce((a, x) => a + x.pcs, 0));
    return { qty: q, stock: p.ok ? stock : null, leadH: p.ok && Number.isFinite(p.leadH) ? Math.round(p.leadH * 10) / 10 : null, today: i === 3 };
  });
  return { unit, points };
}
