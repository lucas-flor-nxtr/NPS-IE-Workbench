// Work Combination Table (WCT) — linha do tempo de um operador, a partir dos mesmos dados do Yamazumi.
// Regras: manual/andar/espera avançam o relógio do operador; a MÁQUINA começa quando o elemento
// anterior do mesmo operador termina e roda em paralelo (não avança o relógio). A espera só existe
// se o usuário inserir um elemento de espera. Barra de máquina que passa do takt "dá a volta" para o início.
import { safeSeconds, type ActivityType, type ValueCategory, type ViewElement, type Operator } from "./yamazumi-domain";

export interface WctSegment {
  from: number;
  to: number;
}
export interface WctRow {
  id: string;
  no: number;
  name: string;
  machine: string;
  activityType: ActivityType;
  valueCategory: ValueCategory;
  seconds: number;
  start: number;
  end: number;
  /** trechos desenhados no eixo 0..takt (mais de um quando a barra dá a volta) */
  segments: WctSegment[];
}
export interface WctResult {
  rows: WctRow[];
  manual: number;
  machine: number;
  walk: number;
  wait: number;
  /** ciclo do operador = manual + andar + espera (máquina não conta) */
  cycle: number;
  takt: number;
  taktFromTarget: boolean;
  overTakt: boolean;
  /** maior ciclo entre todos os operadores desta visão */
  maxCycle: number;
}

function operatorTotal(els: ViewElement[], operatorId: string) {
  let t = 0;
  for (const e of els) if (e.operatorId === operatorId && e.activityType !== "MACHINE") t += safeSeconds(e.seconds);
  return t;
}

/** Divide [start,end] no eixo 0..takt; o que passa do takt volta para o início (limitado a um ciclo). */
export function wrapSegments(start: number, end: number, takt: number): WctSegment[] {
  if (!(takt > 0) || end <= start) return [{ from: start, to: end }];
  if (end - start >= takt) return [{ from: 0, to: takt }];
  if (end <= takt) return [{ from: start, to: end }];
  if (start >= takt) {
    const s = start % takt;
    const e = s + (end - start);
    return e <= takt ? [{ from: s, to: e }] : [{ from: s, to: takt }, { from: 0, to: e - takt }];
  }
  return [{ from: start, to: takt }, { from: 0, to: end - takt }];
}

export interface MachineBalanceRow {
  operatorId: string;
  label: string;
  total: number;
  byMachine: Record<string, number>;
}
export interface MachineBalance {
  /** máquinas/estações na ordem em que aparecem; "" = elementos sem máquina */
  machines: string[];
  rows: MachineBalanceRow[];
  max: number;
}
/** Tempo do operador (manual + caminhada + espera) em cada máquina/estação, para o gráfico de balanceamento. */
export function machineBalance(els: ViewElement[], operators: Operator[]): MachineBalance {
  const machines: string[] = [];
  const rows = operators.map((o) => {
    const byMachine: Record<string, number> = {};
    let total = 0;
    for (const e of els) {
      if (e.operatorId !== o.id || e.activityType === "MACHINE") continue;
      const s = safeSeconds(e.seconds);
      if (s <= 0) continue;
      const m = (e.machine ?? "").trim();
      if (!machines.includes(m)) machines.push(m);
      byMachine[m] = (byMachine[m] ?? 0) + s;
      total += s;
    }
    return { operatorId: o.id, label: o.label, total, byMachine };
  });
  return { machines, rows, max: rows.reduce((m, r) => Math.max(m, r.total), 0) };
}

export function wctForOperator(els: ViewElement[], operators: Operator[], operatorId: string, targetCt: number | null): WctResult {
  const maxCycle = operators.reduce((m, o) => Math.max(m, operatorTotal(els, o.id)), 0);
  const taktFromTarget = !!targetCt && targetCt > 0;
  const takt = taktFromTarget ? (targetCt as number) : maxCycle;
  const mine = els.filter((e) => e.operatorId === operatorId && safeSeconds(e.seconds) > 0);
  const r: WctResult = { rows: [], manual: 0, machine: 0, walk: 0, wait: 0, cycle: 0, takt, taktFromTarget, overTakt: false, maxCycle };
  let clock = 0;
  mine.forEach((e, i) => {
    const s = safeSeconds(e.seconds);
    const start = clock;
    const end = clock + s;
    if (e.activityType === "MACHINE") r.machine += s;
    else {
      clock = end;
      if (e.activityType === "WALK") r.walk += s;
      else if (e.activityType === "WAIT") r.wait += s;
      else r.manual += s;
    }
    r.rows.push({
      id: e.id,
      no: i + 1,
      name: e.name,
      machine: e.machine ?? "",
      activityType: e.activityType,
      valueCategory: e.valueCategory,
      seconds: s,
      start,
      end,
      segments: e.activityType === "MACHINE" ? wrapSegments(start, end, takt) : [{ from: start, to: end }],
    });
  });
  r.cycle = clock;
  r.overTakt = takt > 0 && r.cycle > takt + 1e-9;
  return r;
}
