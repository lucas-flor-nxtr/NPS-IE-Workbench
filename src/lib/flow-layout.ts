// Fluxograma do WIP Buffer: transforma o cenário (etapas, máquinas, rotas) e a análise em nós e ligações com posição.
// Funções puras, sem UI. Máquinas ficam em colunas (uma por etapa), os supermercados entre as colunas e cada modelo
// é uma linha de cor própria, do jeito que o engine encadeia máquina → buffer → máquina.
import type { Scenario } from "./buffer-engine";
import type { FlowAnalysis } from "./flow-engine";

export const MACHINE_W = 184;
export const MACHINE_H = 78;
export const BUFFER_W = 120;
export const BUFFER_H = 62;
export const GAP_X = 68;
export const GAP_Y = 26;
const STEP = MACHINE_W + GAP_X + BUFFER_W + GAP_X;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface FlowNode extends Box {
  id: string;
  kind: "machine" | "buffer";
  /** id da máquina ou índice do supermercado (fronteira entre etapas) */
  ref: string;
  /** etapa (máquina) ou fronteira (buffer) */
  col: number;
  /** modelos (ativos) que passam por aqui */
  models: string[];
}
export interface FlowEdge {
  id: string;
  modelId: string;
  from: string;
  to: string;
  /** chave do buffer do engine (modelo|fronteira), para abrir o detalhe ao clicar na linha */
  bufferKey: string;
  /** posição entre as linhas paralelas que ligam os mesmos dois nós */
  lane: number;
  lanes: number;
}
export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
  width: number;
  height: number;
}

/** Monta o grafo. Só modelos ativos; a ordem das máquinas em cada coluna segue a ordem dos modelos. */
export function buildFlowGraph(sc: Scenario, fa: FlowAnalysis): FlowGraph {
  const active = sc.models.filter((m) => m.active);
  const order = new Map(active.map((m, i) => [m.id, i]));
  const byId = new Map(sc.machines.map((k) => [k.id, k]));

  // máquinas de cada etapa, com os modelos que passam por elas
  const cols: { id: string; models: string[] }[][] = sc.stages.map(() => []);
  for (const m of active) {
    (sc.routes[m.id] ?? []).forEach((mid, s) => {
      if (!mid || !byId.has(mid) || !cols[s]) return;
      const hit = cols[s].find((x) => x.id === mid);
      if (hit) hit.models.push(m.id);
      else cols[s].push({ id: mid, models: [m.id] });
    });
  }
  const rows = Math.max(1, ...cols.map((c) => c.length));
  const colH = (n: number) => n * MACHINE_H + Math.max(0, n - 1) * GAP_Y;
  const height = colH(rows);

  const nodes: FlowNode[] = [];
  cols.forEach((list, s) => {
    list.sort((a, b) => Math.min(...a.models.map((x) => order.get(x) ?? 0)) - Math.min(...b.models.map((x) => order.get(x) ?? 0)));
    const top = (height - colH(list.length)) / 2;
    list.forEach((k, i) => nodes.push({ id: `m:${k.id}`, kind: "machine", ref: k.id, col: s, x: s * STEP, y: top + i * (MACHINE_H + GAP_Y), w: MACHINE_W, h: MACHINE_H, models: k.models }));
  });

  // um supermercado por fronteira usada, na altura média das máquinas que ele liga
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const bounds = new Map<number, { models: Set<string>; ys: number[] }>();
  for (const b of fa.buffers) {
    if (!order.has(b.modelId)) continue;
    const g = bounds.get(b.boundary) ?? { models: new Set<string>(), ys: [] };
    g.models.add(b.modelId);
    for (const id of [b.fromId, b.toId]) {
      const n = nodeById.get(`m:${id}`);
      if (n) g.ys.push(n.y + n.h / 2);
    }
    bounds.set(b.boundary, g);
  }
  for (const [boundary, g] of [...bounds.entries()].sort((a, b) => a[0] - b[0])) {
    const cy = g.ys.length ? g.ys.reduce((t, v) => t + v, 0) / g.ys.length : height / 2;
    nodes.push({ id: `b:${boundary}`, kind: "buffer", ref: String(boundary), col: boundary, x: boundary * STEP + MACHINE_W + GAP_X, y: cy - BUFFER_H / 2, w: BUFFER_W, h: BUFFER_H, models: [...g.models] });
  }

  // ligações: máquina → supermercado → máquina, uma por modelo
  const raw: Omit<FlowEdge, "lane" | "lanes">[] = [];
  for (const b of fa.buffers) {
    if (!order.has(b.modelId) || !nodeById.has(`m:${b.fromId}`) || !nodeById.has(`m:${b.toId}`)) continue;
    raw.push({ id: `${b.key}:in`, modelId: b.modelId, from: `m:${b.fromId}`, to: `b:${b.boundary}`, bufferKey: b.key });
    raw.push({ id: `${b.key}:out`, modelId: b.modelId, from: `b:${b.boundary}`, to: `m:${b.toId}`, bufferKey: b.key });
  }
  const groups = new Map<string, typeof raw>();
  for (const e of raw) groups.set(`${e.from}>${e.to}`, [...(groups.get(`${e.from}>${e.to}`) ?? []), e]);
  const edges: FlowEdge[] = raw.map((e) => {
    const g = groups.get(`${e.from}>${e.to}`) ?? [e];
    return { ...e, lane: g.indexOf(e), lanes: g.length };
  });
  edges.sort((a, b) => (order.get(a.modelId) ?? 0) - (order.get(b.modelId) ?? 0));

  const width = Math.max(1, (sc.stages.length - 1) * STEP + MACHINE_W);
  return { nodes, edges, width, height };
}

/** Curva de saída (lado direito) do nó `a` até a entrada (lado esquerdo) do nó `b`; linhas paralelas ficam lado a lado. */
export function edgePath(a: Box, b: Box, lane: number, lanes: number): string {
  const off = (lane - (lanes - 1) / 2) * 7;
  const x1 = a.x + a.w;
  const y1 = a.y + a.h / 2 + off;
  const x2 = b.x;
  const y2 = b.y + b.h / 2 + off;
  const dx = Math.max(24, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

/** Cores (seguras para daltonismo) e traço de cada modelo, para a cor não ser a única pista. */
const PALETTE = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#475569"];
const DASHES: (string | undefined)[] = [undefined, "7 4", "2 4", "10 4 2 4"];
export function modelStyle(index: number): { color: string; dash: string | undefined } {
  return { color: PALETTE[index % PALETTE.length], dash: DASHES[Math.floor(index / PALETTE.length) % DASHES.length] };
}

export interface View {
  x: number;
  y: number;
  k: number;
}
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.5;
export const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** Zoom e deslocamento para o desenho inteiro caber na área (com margem), centralizado. */
export function fitView(box: Box, area: { w: number; h: number }, pad = 28): View {
  if (box.w <= 0 || box.h <= 0 || area.w <= 0 || area.h <= 0) return { x: 0, y: 0, k: 1 };
  const k = clampZoom(Math.min((area.w - pad * 2) / box.w, (area.h - pad * 2) / box.h, 1.2));
  return { k, x: (area.w - box.w * k) / 2 - box.x * k, y: (area.h - box.h * k) / 2 - box.y * k };
}

/** Zoom em torno de um ponto da tela (o ponto sob o mouse não se mexe). */
export function zoomAt(v: View, px: number, py: number, factor: number): View {
  const k = clampZoom(v.k * factor);
  const f = k / v.k;
  return { k, x: px - (px - v.x) * f, y: py - (py - v.y) * f };
}

/** Caixa que contém todos os nós (já com as posições arrastadas). */
export function boundsOf(nodes: Box[]): Box {
  if (!nodes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x1 = Math.min(...nodes.map((n) => n.x));
  const y1 = Math.min(...nodes.map((n) => n.y));
  const x2 = Math.max(...nodes.map((n) => n.x + n.w));
  const y2 = Math.max(...nodes.map((n) => n.y + n.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
