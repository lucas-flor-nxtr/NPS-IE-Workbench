// Fluxograma da planta (Master data): monta o fluxo de células e máquinas a partir dos estudos salvos do WIP Buffer
// (a rota de cada família diz quem vem depois de quem) e dos Cadastros (a célula de cada máquina, OEE e troca).
// Funções puras, sem tela e sem acesso a dados: o carregamento fica em plant-flow.ts.
import type { MachineDef, ModelDef, Scenario } from "./buffer-engine";
import { splitCells } from "./cells";
import type { DictItem } from "./dictionary";
import type { Box } from "./flow-layout";
import type { YamazumiData, WorkElement } from "./yamazumi-domain";

export interface StudyFlow {
  key: string;
  name: string;
  status: string;
  cell: string;
  sc: Scenario;
}

/** Números da máquina vindos do estudo mais confiável onde ela aparece (aprovado primeiro). */
export interface MachineDefLite {
  oee: number | null;
  setupMin: number | null;
  lotsPerCycle: number;
  stations: number;
  /** segundos por peça, por nome de família */
  ct: Record<string, number>;
}
export interface StudyRef {
  key: string;
  name: string;
}
export interface PlantMachine {
  id: string;
  name: string;
  /** id da célula ("" = sem célula conhecida) */
  cell: string;
  oee: number | null;
  changeoverMin: number | null;
  families: string[];
  studies: StudyRef[];
  def: MachineDefLite | null;
  inDictionary: boolean;
  /** true = a unidade é uma célula inteira (e não uma máquina): o estudo usou a célula como etapa */
  isCell: boolean;
}
export interface PlantFamily {
  name: string;
  kind: ModelDef["kind"];
  campaign: number;
  demandPerDay: number | null;
}
export interface PlantCell {
  id: string;
  name: string;
  line: string;
  /** só máquinas de verdade (a célula como unidade fica em `unit`) */
  machines: string[];
  /** id da unidade "célula inteira" quando algum estudo usou a célula como etapa (senão null) */
  unit: string | null;
  families: string[];
  studies: StudyRef[];
  inDictionary: boolean;
}
export interface PlantEdge {
  id: string;
  from: string;
  to: string;
  families: string[];
  studies: StudyRef[];
}
/** Ligação feita à mão no fluxograma. Os ids são de nós: "C:<célula>" ou "M:<máquina>" (nomes em minúsculas). */
export interface PlantLink {
  from: string;
  to: string;
  /** famílias que passam por esta ligação (sem isto = todas) */
  families?: string[];
}
export interface PlantLine {
  id: string;
  name: string;
}
export interface PlantFlow {
  lines: PlantLine[];
  links: PlantLink[];
  cells: PlantCell[];
  /** unidades dos estudos: máquinas e células usadas como etapa */
  machines: PlantMachine[];
  /** a célula como unidade, para toda célula (existe mesmo que nenhum estudo a tenha usado) */
  cellUnits: Record<string, PlantMachine>;
  machineEdges: PlantEdge[];
  cellEdges: PlantEdge[];
  families: string[];
  familyInfo: Record<string, PlantFamily>;
}

export const norm = (s: string) => s.trim().toLowerCase();
const STATUS_ORDER: Record<string, number> = { aprovado: 0, revisao: 1, rascunho: 2 };
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

function addRef(list: StudyRef[], s: StudyRef) {
  if (!list.some((x) => x.key === s.key)) list.push(s);
}

/** Junta estudos e cadastros num fluxo único da planta. Estudos obsoletos ficam de fora. */
export function buildPlantFlow(studies: StudyFlow[], dict: DictItem[], links: PlantLink[] = []): PlantFlow {
  const dictCells = dict.filter((i) => i.kind === "celula" && i.active);
  const cellName = new Map<string, string>();
  const cellLine = new Map<string, string>();
  for (const c of dictCells) {
    cellName.set(norm(c.name), c.name);
    cellLine.set(norm(c.name), c.parent);
  }
  const machines = new Map<string, PlantMachine>();
  const regCell = (name: string) => {
    const id = norm(name);
    if (id && !cellName.has(id)) cellName.set(id, name.trim());
    return id;
  };
  for (const dm of dict.filter((i) => i.kind === "maquina" && i.active)) {
    if (cellName.has(norm(dm.name))) continue; // nome de célula: é a célula usada como etapa, não uma máquina
    machines.set(norm(dm.name), {
      id: norm(dm.name),
      name: dm.name,
      cell: dm.parent ? regCell(dm.parent) : "",
      oee: dm.oee,
      changeoverMin: dm.changeoverMin,
      families: [],
      studies: [],
      def: null,
      inDictionary: true,
      isCell: false,
    });
  }
  const cellUnitsMap = new Map<string, PlantMachine>();
  const cellUnitOf = (cid: string): PlantMachine => {
    let u = cellUnitsMap.get(cid);
    if (!u) {
      const dc = dictCells.find((d) => norm(d.name) === cid);
      u = { id: `cell:${cid}`, name: cellName.get(cid) ?? cid, cell: cid, oee: dc?.oee ?? null, changeoverMin: dc?.changeoverMin ?? null, families: [], studies: [], def: null, inDictionary: !!dc, isCell: true };
      cellUnitsMap.set(cid, u);
    }
    return u;
  };

  const allUnitsMap = new Map<string, PlantMachine>();
  const familyInfo: Record<string, PlantFamily> = {};
  const edges = new Map<string, { from: string; to: string; families: Set<string>; studies: StudyRef[] }>();
  const ordered = studies
    .filter((s) => s.status !== "obsoleto")
    .sort((a, b) => (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3) || a.name.localeCompare(b.name));

  for (const st of ordered) {
    const sc = st.sc;
    const ref: StudyRef = { key: st.key, name: st.name };
    const studyCells = splitCells(st.cell);
    const famOf = new Map<string, string>();
    for (const m of sc.models) {
      if (!m.active || !m.name.trim()) continue;
      famOf.set(m.id, m.name.trim());
      if (!familyInfo[m.name.trim()]) familyInfo[m.name.trim()] = { name: m.name.trim(), kind: m.kind, campaign: m.campaign, demandPerDay: m.demandPerDay };
    }
    const idOf = new Map<string, string>();
    for (const k of sc.machines) {
      const nid = norm(k.name);
      if (!nid) continue;
      // a linha do estudo é uma célula inteira quando o nome é de uma célula (dos Cadastros ou do próprio estudo)
      const asCell = cellName.has(nid) || studyCells.some((c) => norm(c) === nid);
      if (asCell) regCell(k.name);
      const pm = asCell ? cellUnitOf(nid) : (machines.get(nid) ?? undefined);
      const id = pm ? pm.id : nid;
      idOf.set(k.id, id);
      let cur = pm;
      if (!cur) {
        cur = { id, name: k.name.trim(), cell: studyCells.length === 1 ? regCell(studyCells[0]) : "", oee: null, changeoverMin: null, families: [], studies: [], def: null, inDictionary: false, isCell: false };
        machines.set(id, cur);
      }
      allUnitsMap.set(id, cur);
      addRef(cur.studies, ref);
      if (cur.oee == null) cur.oee = k.oee;
      if (cur.changeoverMin == null) cur.changeoverMin = k.setupMin;
      if (!cur.def) cur.def = { oee: k.oee, setupMin: k.setupMin, lotsPerCycle: k.lotsPerCycle, stations: k.stations ?? 1, ct: {} };
      for (const [mid, ct] of Object.entries(k.ct)) {
        const fam = famOf.get(mid);
        if (fam && typeof ct === "number" && ct > 0 && cur.def.ct[fam] == null) cur.def.ct[fam] = ct;
      }
    }
    for (const [mid, fam] of famOf) {
      const route = sc.routes[mid] ?? [];
      let prev: string | null = null;
      for (const x of route) {
        const id = x ? idOf.get(x) : undefined;
        if (!id) continue;
        const pm = allUnitsMap.get(id)!;
        if (!pm.families.includes(fam)) pm.families.push(fam);
        if (prev && prev !== id) {
          const ek = `${prev}>${id}`;
          const e = edges.get(ek) ?? { from: prev, to: id, families: new Set<string>(), studies: [] };
          e.families.add(fam);
          addRef(e.studies, ref);
          edges.set(ek, e);
        }
        prev = id;
      }
    }
  }

  // células: as dos cadastros + as que as máquinas apontam
  const cells = new Map<string, PlantCell>();
  const ensureCell = (id: string): PlantCell => {
    let c = cells.get(id);
    if (!c) {
      c = { id, name: id ? (cellName.get(id) ?? id) : "(no cell)", line: id ? (cellLine.get(id) ?? "") : "", machines: [], unit: null, families: [], studies: [], inDictionary: dictCells.some((d) => norm(d.name) === id) };
      cells.set(id, c);
    }
    return c;
  };
  for (const c of dictCells) ensureCell(norm(c.name));
  for (const [id, m] of machines) if (m.inDictionary && m.studies.length === 0 && cellName.has(id)) machines.delete(id);
  const usedCellUnits = [...cellUnitsMap.values()].filter((u) => u.studies.length > 0);
  const mlist = [...machines.values(), ...usedCellUnits].sort((a, b) => byName(a.name, b.name));
  for (const m of mlist) {
    m.families.sort(byName);
    const c = ensureCell(m.cell);
    if (m.isCell) c.unit = m.id;
    else c.machines.push(m.id);
    for (const f of m.families) if (!c.families.includes(f)) c.families.push(f);
    for (const s of m.studies) addRef(c.studies, s);
  }
  const cellOf = (mid: string) => allUnitsMap.get(mid)?.cell ?? machines.get(mid)?.cell ?? "";
  const machineEdges: PlantEdge[] = [...edges.entries()].map(([id, e]) => ({ id, from: e.from, to: e.to, families: [...e.families].sort(byName), studies: e.studies }));
  const ce = new Map<string, { from: string; to: string; families: Set<string>; studies: StudyRef[] }>();
  for (const e of machineEdges) {
    const a = cellOf(e.from);
    const b = cellOf(e.to);
    if (a === b) continue;
    const k = `${a}>${b}`;
    const x = ce.get(k) ?? { from: a, to: b, families: new Set<string>(), studies: [] };
    for (const f of e.families) x.families.add(f);
    for (const s of e.studies) addRef(x.studies, s);
    ce.set(k, x);
  }
  const cellEdges: PlantEdge[] = [...ce.entries()].map(([id, e]) => ({ id, from: e.from, to: e.to, families: [...e.families].sort(byName), studies: e.studies }));
  const cellList = [...cells.values()].filter((c) => c.id !== "" || c.machines.length > 0 || c.unit).sort((a, b) => byName(a.name, b.name));
  for (const c of cellList) {
    c.families.sort(byName);
    const cu = cellUnitOf(c.id);
    if (cu.studies.length === 0) cu.families = [...c.families];
  }
  const lineMap = new Map<string, string>();
  for (const l of dict.filter((i) => i.kind === "linha" && i.active)) lineMap.set(norm(l.name), l.name);
  for (const c of cellList) if (c.line.trim() && !lineMap.has(norm(c.line))) lineMap.set(norm(c.line), c.line.trim());
  const lines: PlantLine[] = [...lineMap.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => byName(a.name, b.name));
  const cellUnits: Record<string, PlantMachine> = {};
  for (const c of cellList) cellUnits[c.id] = usedCellUnits.find((u) => u.cell === c.id) ?? cellUnitOf(c.id);
  // famílias citadas só por ligações (ex.: vindas da carga em massa) também precisam existir na lista: o desenho dá cor e legenda a cada uma
  const allFamilies = new Set(Object.keys(familyInfo));
  for (const l of links) for (const f of l.families ?? []) if (f.trim()) allFamilies.add(f);
  return { lines, links, cells: cellList, machines: mlist, cellUnits, machineEdges, cellEdges, families: [...allFamilies].sort(byName), familyInfo };
}

// ---------- posições ----------

/** Coluna de cada nó = maior caminho desde uma origem. Ciclos (retrabalho) não travam: a volta é ignorada. */
export function rankNodes(ids: string[], edges: [string, string][]): Map<string, number> {
  const set = new Set(ids);
  const adj = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const [a, b] of edges) if (set.has(a) && set.has(b) && a !== b) adj.get(a)!.push(b);
  const state = new Map<string, 0 | 1 | 2>();
  const back = new Set<string>();
  const visit = (u: string) => {
    state.set(u, 1);
    for (const v of adj.get(u)!) {
      const s = state.get(v) ?? 0;
      if (s === 1) back.add(`${u}>${v}`);
      else if (s === 0) visit(v);
    }
    state.set(u, 2);
  };
  for (const i of ids) if (!state.get(i)) visit(i);
  const indeg = new Map<string, number>(ids.map((i) => [i, 0]));
  const dag = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const [u, vs] of adj) for (const v of vs) if (!back.has(`${u}>${v}`)) {
    dag.get(u)!.push(v);
    indeg.set(v, (indeg.get(v) ?? 0) + 1);
  }
  const rank = new Map<string, number>(ids.map((i) => [i, 0]));
  const queue = ids.filter((i) => (indeg.get(i) ?? 0) === 0);
  while (queue.length) {
    const u = queue.shift()!;
    for (const v of dag.get(u)!) {
      rank.set(v, Math.max(rank.get(v) ?? 0, (rank.get(u) ?? 0) + 1));
      indeg.set(v, (indeg.get(v) ?? 0) - 1);
      if (indeg.get(v) === 0) queue.push(v);
    }
  }
  return rank;
}

export const CELL_W = 210;
export const CELL_H = 96;
export const MACH_W = 156;
export const MACH_H = 58;
const GAP_COL = 96;
const GAP_ROW = 26;
const FRAME_PAD = 14;
const FRAME_HEAD = 28;

export interface PlantLayout {
  /** caixa de cada nó (célula no modo células; máquina no modo máquinas) */
  boxes: Map<string, Box>;
  /** quadro de cada célula (só no modo máquinas) */
  frames: Map<string, Box>;
  /** nós sem ligação em nenhum estudo (ficam na última coluna) */
  isolated: Set<string>;
  width: number;
  height: number;
}

function cellRanks(flow: PlantFlow): { rank: Map<string, number>; isolated: Set<string> } {
  const linked = new Set<string>();
  for (const e of flow.cellEdges) {
    linked.add(e.from);
    linked.add(e.to);
  }
  const ids = flow.cells.map((c) => c.id);
  const rank = rankNodes(ids.filter((i) => linked.has(i)), flow.cellEdges.map((e) => [e.from, e.to]));
  const isolated = new Set(ids.filter((i) => !linked.has(i)));
  const last = linked.size ? Math.max(...rank.values()) + 1 : 0;
  for (const i of isolated) rank.set(i, last);
  return { rank, isolated };
}

/** Ordena as células de cada coluna pela média da posição de quem vem antes (menos cruzamentos). */
export function orderColumns(ids: string[], rank: Map<string, number>, edges: [string, string][]): string[][] {
  const maxR = Math.max(0, ...ids.map((i) => rank.get(i) ?? 0));
  const cols: string[][] = Array.from({ length: maxR + 1 }, () => []);
  for (const i of ids) cols[rank.get(i) ?? 0].push(i);
  const pos = new Map<string, number>();
  cols.forEach((col, c) => {
    if (c > 0)
      col.sort((a, b) => {
        const m = (x: string) => {
          const ps = edges.filter(([f, t]) => t === x && pos.has(f)).map(([f]) => pos.get(f)!);
          return ps.length ? ps.reduce((s, v) => s + v, 0) / ps.length : Infinity;
        };
        return m(a) - m(b);
      });
    col.forEach((id, i) => pos.set(id, i));
  });
  return cols;
}

export function layoutCells(flow: PlantFlow): PlantLayout {
  const { rank, isolated } = cellRanks(flow);
  const cols = orderColumns(flow.cells.map((c) => c.id), rank, flow.cellEdges.map((e) => [e.from, e.to]));
  const colH = (n: number) => n * CELL_H + Math.max(0, n - 1) * GAP_ROW;
  const height = Math.max(CELL_H, ...cols.map((c) => colH(c.length)));
  const boxes = new Map<string, Box>();
  cols.forEach((col, c) => {
    const top = (height - colH(col.length)) / 2;
    col.forEach((id, i) => boxes.set(id, { x: c * (CELL_W + GAP_COL), y: top + i * (CELL_H + GAP_ROW), w: CELL_W, h: CELL_H }));
  });
  return { boxes, frames: new Map(), isolated, width: Math.max(1, cols.length * (CELL_W + GAP_COL) - GAP_COL), height };
}

export function layoutMachines(flow: PlantFlow): PlantLayout {
  const { rank: cRank, isolated: isoCells } = cellRanks(flow);
  const cols = orderColumns(flow.cells.map((c) => c.id), cRank, flow.cellEdges.map((e) => [e.from, e.to]));
  type Block = { id: string; w: number; h: number; inner: Map<string, Box> };
  const blocks = new Map<string, Block>();
  for (const c of flow.cells) {
    const ids = c.unit ? [c.unit, ...c.machines] : c.machines;
    const intra = flow.machineEdges.filter((e) => ids.includes(e.from) && ids.includes(e.to)).map((e) => [e.from, e.to] as [string, string]);
    const rank = rankNodes(ids, intra);
    const sub: string[][] = [];
    for (const id of ids) (sub[rank.get(id) ?? 0] ??= []).push(id);
    const inner = new Map<string, Box>();
    let maxStack = 0;
    sub.forEach((list, s) => {
      if (!list) return;
      maxStack = Math.max(maxStack, list.length);
      list.forEach((id, i) => inner.set(id, { x: FRAME_PAD + s * (MACH_W + 44), y: FRAME_HEAD + FRAME_PAD + i * (MACH_H + 14), w: MACH_W, h: MACH_H }));
    });
    const subCols = Math.max(1, sub.length);
    blocks.set(c.id, {
      id: c.id,
      w: FRAME_PAD * 2 + subCols * MACH_W + (subCols - 1) * 44,
      h: FRAME_HEAD + FRAME_PAD * 2 + Math.max(1, maxStack) * MACH_H + Math.max(0, maxStack - 1) * 14,
      inner,
    });
  }
  const colW = cols.map((col) => Math.max(...col.map((id) => blocks.get(id)!.w), 0));
  const colH = cols.map((col) => col.reduce((s, id) => s + blocks.get(id)!.h, 0) + Math.max(0, col.length - 1) * 30);
  const height = Math.max(1, ...colH);
  const boxes = new Map<string, Box>();
  const frames = new Map<string, Box>();
  let x = 0;
  cols.forEach((col, c) => {
    let y = (height - colH[c]) / 2;
    for (const id of col) {
      const b = blocks.get(id)!;
      frames.set(id, { x, y, w: b.w, h: b.h });
      for (const [mid, r] of b.inner) boxes.set(mid, { x: x + r.x, y: y + r.y, w: r.w, h: r.h });
      y += b.h + 30;
    }
    x += colW[c] + GAP_COL;
  });
  const isolated = new Set(flow.machines.filter((m) => !flow.machineEdges.some((e) => e.from === m.id || e.to === m.id)).map((m) => m.id));
  void isoCells;
  return { boxes, frames, isolated, width: Math.max(1, x - GAP_COL), height };
}

// ---------- levar para um estudo ----------

/** Todas as unidades que dá para levar para um estudo: máquinas, células usadas como etapa e a célula inteira de cada célula. */
export function allUnits(flow: PlantFlow): Map<string, PlantMachine> {
  const out = new Map<string, PlantMachine>();
  for (const u of Object.values(flow.cellUnits)) out.set(u.id, u);
  for (const m of flow.machines) out.set(m.id, m);
  return out;
}

/** Coluna de cada unidade no fluxo. Célula sem estudo herda a ordem das células (ligação célula → célula). */
function unitRanks(flow: PlantFlow): Map<string, number> {
  const units = allUnits(flow);
  const cellUnit = (cid: string) => flow.cellUnits[cid]?.id;
  const edges: [string, string][] = flow.machineEdges.map((e) => [e.from, e.to]);
  for (const e of flow.cellEdges) {
    const a = cellUnit(e.from);
    const b = cellUnit(e.to);
    if (a && b) edges.push([a, b]);
  }
  // ligações feitas à mão no fluxograma
  const unitOfNode = (n: string) => (n.startsWith("C:") ? cellUnit(n.slice(2)) : n.startsWith("M:") && units.has(n.slice(2)) ? n.slice(2) : undefined);
  for (const l of flow.links) {
    const a = unitOfNode(l.from);
    const b = unitOfNode(l.to);
    if (a && b && a !== b) edges.push([a, b]);
  }
  return rankNodes([...units.keys()], edges);
}

/** Unidades na ordem do processo (coluna global, depois célula e nome). */
export function orderMachines(flow: PlantFlow, ids: string[]): string[] {
  const units = allUnits(flow);
  const rank = unitRanks(flow);
  const cellRank = cellRanks(flow).rank;
  return [...new Set(ids)]
    .filter((i) => units.has(i))
    .sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || (cellRank.get(units.get(a)!.cell) ?? 0) - (cellRank.get(units.get(b)!.cell) ?? 0) || byName(units.get(a)!.name, units.get(b)!.name));
}

/** Todas as máquinas de verdade de uma célula (para marcar "a célula inteira em máquinas"). */
export function machinesOfCell(flow: PlantFlow, cellId: string): string[] {
  return flow.cells.find((c) => c.id === cellId)?.machines ?? [];
}

/** Só máquinas de verdade: uma célula usada como unidade vira as máquinas dela (o Yamazumi trabalha com máquinas). */
export function machinesOfUnits(flow: PlantFlow, ids: string[]): string[] {
  const units = allUnits(flow);
  const out: string[] = [];
  for (const id of ids) {
    const u = units.get(id);
    if (!u) continue;
    if (u.isCell) out.push(...machinesOfCell(flow, u.cell));
    else out.push(id);
  }
  return orderMachines(flow, out);
}
export interface WipSeed {
  stages: Scenario["stages"];
  buffers: Scenario["buffers"];
  models: Scenario["models"];
  machines: Scenario["machines"];
  routes: Scenario["routes"];
  multiples: Scenario["multiples"];
}

/** Estudo do WIP Buffer pré-preenchido: uma etapa por coluna do fluxo, famílias e rotas como nos estudos, CT/OEE/troca copiados. */
export function wipSeed(flow: PlantFlow, machineIds: string[]): WipSeed {
  const ids = orderMachines(flow, machineIds);
  const mach = allUnits(flow);
  const rank = unitRanks(flow);
  const stageRanks = [...new Set(ids.map((i) => rank.get(i) ?? 0))].sort((a, b) => a - b);
  const stageOf = (id: string) => stageRanks.indexOf(rank.get(id) ?? 0);
  const fams = flow.families.filter((f) => ids.some((i) => mach.get(i)!.families.includes(f)));
  const models: Scenario["models"] = fams.map((f, i) => {
    const info = flow.familyInfo[f];
    return { id: `f-${i + 1}`, name: f, active: true, kind: info?.kind ?? "campanha", campaign: info?.campaign ?? 0, demandPerDay: info?.demandPerDay ?? null };
  });
  const famId = new Map(models.map((m) => [m.name, m.id]));
  const machines: Scenario["machines"] = ids.map((id, i): MachineDef => {
    const m = mach.get(id)!;
    const ct: Record<string, number | null> = {};
    for (const [f, v] of Object.entries(m.def?.ct ?? {})) if (famId.has(f)) ct[famId.get(f)!] = v;
    return { id: `m-${i + 1}`, name: m.name, oee: m.oee ?? m.def?.oee ?? 0.85, setupMin: m.changeoverMin ?? m.def?.setupMin ?? 0, lotsPerCycle: m.def?.lotsPerCycle ?? 1, stations: m.def?.stations ?? 1, extraHours: 0, ct, setupOverrides: {} };
  });
  const stages: Scenario["stages"] = stageRanks.map((_, s) => {
    const names = ids.filter((id) => stageOf(id) === s).map((id) => mach.get(id)!.name);
    return { id: `s-${s + 1}`, name: names.join(" / ").slice(0, 60) || `Stage ${s + 1}` };
  });
  const routes: Scenario["routes"] = {};
  const multiples: Scenario["multiples"] = {};
  for (const mod of models) {
    routes[mod.id] = stages.map((_, s) => {
      const hit = ids.findIndex((id) => stageOf(id) === s && mach.get(id)!.families.includes(mod.name));
      return hit >= 0 ? machines[hit].id : null;
    });
    multiples[mod.id] = stages.slice(1).map(() => null);
  }
  const buffers: Scenario["buffers"] = stages.slice(1).map((st, i) => ({ code: String.fromCharCode(65 + Math.min(25, i)), name: `Antes ${st.name}` }));
  return { stages, buffers, models, machines, routes, multiples };
}

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const nstr = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Valida o pré-preenchimento vindo do estado da navegação (nunca confia no formato). */
export function parseWipSeed(state: unknown): WipSeed | null {
  if (!isObj(state) || !isObj(state.seed)) return null;
  const s = state.seed;
  const arr = (v: unknown, max: number) => (Array.isArray(v) && v.length <= max ? v : null);
  const st = arr(s.stages, 40);
  const mo = arr(s.models, 60);
  const ma = arr(s.machines, 80);
  if (!st || !mo || !ma || !isObj(s.routes) || !isObj(s.multiples)) return null;
  const stages = st.filter(isObj).map((x) => ({ id: nstr(x.id, 40), name: nstr(x.name, 80) }));
  const models = mo.filter(isObj).map((x) => ({ id: nstr(x.id, 40), name: nstr(x.name, 80), active: x.active !== false, kind: x.kind === "continuo" ? ("continuo" as const) : ("campanha" as const), campaign: Math.max(0, num(x.campaign, 0)), demandPerDay: typeof x.demandPerDay === "number" && Number.isFinite(x.demandPerDay) ? x.demandPerDay : null }));
  const machines = ma.filter(isObj).map((x): MachineDef => {
    const ct: Record<string, number | null> = {};
    if (isObj(x.ct)) for (const [k, v] of Object.entries(x.ct)) ct[k.slice(0, 40)] = typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
    return { id: nstr(x.id, 40), name: nstr(x.name, 80), oee: Math.min(1, Math.max(0.01, num(x.oee, 0.85))), setupMin: Math.max(0, num(x.setupMin, 0)), lotsPerCycle: Math.max(1, Math.round(num(x.lotsPerCycle, 1))), stations: Math.min(8, Math.max(1, Math.round(num(x.stations, 1)))), extraHours: 0, ct, setupOverrides: {} };
  });
  if (!stages.length || stages.some((x) => !x.id) || models.some((x) => !x.id) || machines.some((x) => !x.id)) return null;
  const routes: Scenario["routes"] = {};
  const multiples: Scenario["multiples"] = {};
  const machineIds = new Set(machines.map((m) => m.id));
  for (const m of models) {
    const r = (s.routes as Record<string, unknown>)[m.id];
    routes[m.id] = stages.map((_, i) => (Array.isArray(r) && typeof r[i] === "string" && machineIds.has(r[i] as string) ? (r[i] as string) : null));
    multiples[m.id] = stages.slice(1).map(() => null);
  }
  const buffers = stages.slice(1).map((x, i) => ({ code: String.fromCharCode(65 + Math.min(25, i)), name: `Antes ${x.name}`.slice(0, 80) }));
  return { stages, buffers, models, machines, routes, multiples };
}

export interface YamazumiPrefill {
  cell: string;
  data: YamazumiData;
}

/** Cenário do Yamazumi pré-preenchido: famílias e uma linha de tempo de máquina (CT) por máquina escolhida. */
export function yamazumiPrefill(flow: PlantFlow, machineIds: string[], newId: () => string, cell: string, operators = 3): YamazumiPrefill {
  const ids = machinesOfUnits(flow, machineIds);
  const mach = allUnits(flow);
  const fams = flow.families.filter((f) => ids.some((i) => mach.get(i)!.families.includes(f)));
  const ops = Array.from({ length: Math.max(1, operators) }, (_, i) => ({ id: newId(), label: `Op ${i + 1}` }));
  const elements: WorkElement[] = ids.map((id, i) => {
    const m = mach.get(id)!;
    const times: Record<string, number> = {};
    for (const f of fams) {
      const v = m.def?.ct[f];
      if (v && v > 0) times[f] = Math.round(v * 100) / 100;
    }
    return { id: newId(), operatorId: ops[i % ops.length].id, name: `${m.name} (machine time)`, valueCategory: "VA", activityType: "MACHINE", machine: m.name, times };
  });
  return {
    cell,
    data: { modelMode: fams.length > 1 ? "OVERLAY" : "SINGLE", models: fams.map((f, i) => ({ model: f, mixPercent: i === 0 ? 100 : 0 })), operators: ops, elements },
  };
}
