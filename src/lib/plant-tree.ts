// Hierarquia do fluxograma da planta: célula > máquina, cada nível podendo ser recolhido (vira uma caixa só)
// ou aberto (mostra o que tem dentro). As ligações (dos estudos e as feitas à mão) são "subidas" até o que está
// visível: se a célula está recolhida, a ligação entre duas máquinas dela vira ligação da célula.
// Funções puras, sem tela e sem acesso a dados.
import type { Box } from "./flow-layout";
import { CELL_H, CELL_W, MACH_H, MACH_W, orderColumns, rankNodes, type PlantFlow, type PlantLink, type StudyRef } from "./plant-flow-graph";

export type NodeKind = "cell" | "machine";
export interface TNode {
  id: string;
  kind: NodeKind;
  name: string;
  parent: string | null;
  children: string[];
}
export interface PlantTree {
  nodes: Map<string, TNode>;
  roots: string[];
}

export const cellNode = (id: string) => `C:${id}`;
export const machineNode = (id: string) => `M:${id}`;
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Monta a árvore: a célula é o item principal (a linha é só uma etiqueta dela); células contêm máquinas. */
export function buildTree(flow: PlantFlow): PlantTree {
  const nodes = new Map<string, TNode>();
  const roots: string[] = [];
  const add = (n: TNode) => nodes.set(n.id, n);
  for (const c of flow.cells) {
    add({ id: cellNode(c.id), kind: "cell", name: c.name, parent: null, children: [] });
    for (const mid of c.machines) {
      const m = flow.machines.find((x) => x.id === mid);
      if (!m) continue;
      add({ id: machineNode(mid), kind: "machine", name: m.name, parent: cellNode(c.id), children: [] });
      nodes.get(cellNode(c.id))!.children.push(machineNode(mid));
    }
  }
  for (const n of nodes.values()) n.children.sort((a, b) => byName(nodes.get(a)!.name, nodes.get(b)!.name));
  for (const n of [...nodes.values()].filter((x) => x.parent == null).sort((a, b) => byName(a.name, b.name))) roots.push(n.id);
  return { nodes, roots };
}

/** Nó da árvore de uma unidade dos estudos: a célula usada como etapa é o nó da célula; máquina é o nó da máquina. */
export function nodeOfUnit(tree: PlantTree, unitId: string): string | null {
  const id = unitId.startsWith("cell:") ? cellNode(unitId.slice(5)) : machineNode(unitId);
  return tree.nodes.has(id) ? id : null;
}

export function ancestorsOf(tree: PlantTree, id: string): string[] {
  const out: string[] = [];
  let p = tree.nodes.get(id)?.parent ?? null;
  while (p) {
    out.push(p);
    p = tree.nodes.get(p)?.parent ?? null;
  }
  return out;
}
export const isInside = (tree: PlantTree, id: string, container: string) => ancestorsOf(tree, id).includes(container);

/** O que se enxerga no lugar de um nó: ele mesmo, ou a caixa recolhida mais alta que o contém. */
export function visibleOf(tree: PlantTree, expanded: Set<string>, id: string): string {
  let vis = id;
  for (const a of ancestorsOf(tree, id)) if (!expanded.has(a)) vis = a;
  return vis;
}

/** Atalhos de nível: só células (recolhidas) ou células abertas até as máquinas. */
export function presetExpanded(tree: PlantTree, level: "cells" | "machines"): Set<string> {
  const out = new Set<string>();
  if (level === "machines") for (const n of tree.nodes.values()) if (n.children.length) out.add(n.id);
  return out;
}

export interface VEdge {
  id: string;
  from: string;
  to: string;
  families: string[];
  studies: StudyRef[];
  /** ligações feitas à mão que formam esta seta (com os ids originais) */
  manual: PlantLink[];
  /** há ligação à mão sem famílias definidas (vale para todas): desenhada em cinza */
  plainManual: boolean;
}

/** Setas entre o que está visível. Ligações dos estudos e manuais; as de uma caixa para dentro dela mesma somem. */
export function visibleEdges(flow: PlantFlow, tree: PlantTree, expanded: Set<string>, opts: { studies: boolean } = { studies: true }): VEdge[] {
  const out = new Map<string, VEdge>();
  const put = (a: string | null, b: string | null, fams: string[], studies: StudyRef[], manual: PlantLink | null) => {
    if (!a || !b) return;
    const va = visibleOf(tree, expanded, a);
    const vb = visibleOf(tree, expanded, b);
    if (va === vb || isInside(tree, va, vb) || isInside(tree, vb, va)) return;
    const k = `${va}>${vb}`;
    const e = out.get(k) ?? { id: k, from: va, to: vb, families: [], studies: [], manual: [], plainManual: false };
    for (const f of fams) if (!e.families.includes(f)) e.families.push(f);
    for (const s of studies) if (!e.studies.some((x) => x.key === s.key)) e.studies.push(s);
    if (manual) {
      e.manual.push(manual);
      if (!manual.families?.length) e.plainManual = true;
    }
    out.set(k, e);
  };
  if (opts.studies) for (const e of flow.machineEdges) put(nodeOfUnit(tree, e.from), nodeOfUnit(tree, e.to), e.families, e.studies, null);
  for (const l of flow.links) put(tree.nodes.has(l.from) ? l.from : null, tree.nodes.has(l.to) ? l.to : null, l.families ?? [], [], l);
  return [...out.values()].map((e) => ({ ...e, families: e.families.sort(byName) }));
}

/** Pode ligar A a B? Não: iguais, um dentro do outro, ou nós que não existem. */
export function linkProblem(tree: PlantTree, from: string, to: string): "same" | "nested" | "missing" | null {
  if (!tree.nodes.has(from) || !tree.nodes.has(to)) return "missing";
  if (from === to) return "same";
  if (isInside(tree, from, to) || isInside(tree, to, from)) return "nested";
  return null;
}

/** Adiciona a ligação; se o par já existe, junta as famílias (sem famílias = todas). */
export function addLink(links: PlantLink[], from: string, to: string, families?: string[]): PlantLink[] {
  const fams = families && families.length ? [...new Set(families)] : undefined;
  const cur = links.find((l) => l.from === from && l.to === to);
  if (!cur) return [...links, fams ? { from, to, families: fams } : { from, to }];
  const merged = cur.families?.length && fams ? [...new Set([...cur.families, ...fams])] : undefined;
  return links.map((l) => (l === cur ? (merged ? { from, to, families: merged } : { from, to }) : l));
}
export const removeLink = (links: PlantLink[], from: string, to: string): PlantLink[] => links.filter((l) => !(l.from === from && l.to === to));

/** Lê as ligações guardadas (nunca confia no formato). */
export function parseLinks(raw: string | null | undefined): PlantLink[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v) || v.length > 5000) return [];
    const ok = (s: unknown): s is string => typeof s === "string" && s.length <= 300 && /^[CM]:/.test(s);
    const out: PlantLink[] = [];
    for (const x of v) {
      const o = x as { from?: unknown; to?: unknown; families?: unknown };
      if (o && ok(o.from) && ok(o.to) && o.from !== o.to && !out.some((l) => l.from === o.from && l.to === o.to)) {
        const fams = Array.isArray(o.families) ? o.families.filter((f): f is string => typeof f === "string" && f.length <= 80).slice(0, 60) : [];
        out.push(fams.length ? { from: o.from, to: o.to, families: fams } : { from: o.from, to: o.to });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Unidades (máquinas, ou a célula inteira) que a caixa marca para levar a um estudo. */
export function pickIdsOf(flow: PlantFlow, tree: PlantTree, expanded: Set<string>, id: string): string[] {
  const n = tree.nodes.get(id);
  if (!n) return [];
  if (n.kind === "machine") return [id.slice(2)];
  const cid = id.slice(2);
  if (expanded.has(id)) return flow.cells.find((c) => c.id === cid)?.machines ?? [];
  return flow.cellUnits[cid] ? [flow.cellUnits[cid].id] : [];
}

// ---------- posições ----------

const GAP_COL = 80;
const GAP_ROW = 22;
const PAD = 14;
const HEAD = 30;

export interface TreeLayout {
  /** caixa (coordenadas absolutas) de tudo que está visível: nós recolhidos, máquinas e quadros abertos */
  boxes: Map<string, Box>;
  /** quais caixas são quadros abertos (têm o conteúdo dentro) */
  frames: Set<string>;
  /** profundidade de cada caixa (quadros de fora primeiro) */
  depth: Map<string, number>;
  /** nós visíveis sem nenhuma seta */
  loose: Set<string>;
  width: number;
  height: number;
}

const leafSize = (k: NodeKind) => (k === "cell" ? { w: CELL_W, h: CELL_H } : { w: MACH_W, h: MACH_H });

export function layoutTree(tree: PlantTree, expanded: Set<string>, edges: VEdge[]): TreeLayout {
  const boxes = new Map<string, Box>();
  const frames = new Set<string>();
  const depth = new Map<string, number>();
  const isOpen = (id: string) => {
    const n = tree.nodes.get(id);
    return !!n && n.children.length > 0 && expanded.has(id);
  };
  /** filho (de `container`) que contém o nó, ou undefined se o nó está fora do container */
  const childUnder = (container: string | null, id: string): string | undefined => {
    let cur: string | null = id;
    while (cur) {
      const p: string | null = tree.nodes.get(cur)?.parent ?? null;
      if (p === container) return cur;
      cur = p;
    }
    return undefined;
  };
  interface Plan {
    w: number;
    h: number;
    at: Map<string, { x: number; y: number }>;
  }
  const plans = new Map<string, Plan>();
  const sizes = new Map<string, { w: number; h: number }>();

  const arrange = (container: string | null, ids: string[]): Plan => {
    const inner: [string, string][] = [];
    for (const e of edges) {
      const a = childUnder(container, e.from);
      const b = childUnder(container, e.to);
      if (a && b && a !== b && ids.includes(a) && ids.includes(b)) inner.push([a, b]);
    }
    const linked = new Set(inner.flat());
    const linkedIds = ids.filter((i) => linked.has(i));
    const loose = ids.filter((i) => !linked.has(i));
    const rank = rankNodes(linkedIds, inner);
    const cols = linkedIds.length ? orderColumns(linkedIds, rank, inner) : [];
    const at = new Map<string, { x: number; y: number }>();
    const colW = cols.map((c) => Math.max(...c.map((i) => sizeOf(i).w)));
    const colH = cols.map((c) => c.reduce((s, i) => s + sizeOf(i).h, 0) + Math.max(0, c.length - 1) * GAP_ROW);
    // os nós soltos (sem ligação) ficam juntos numa grade ao lado, até virem ligados
    const nCols = loose.length ? Math.min(4, Math.max(1, Math.ceil(Math.sqrt(loose.length)))) : 0;
    const gridCols: string[][] = Array.from({ length: nCols }, () => []);
    loose.forEach((id, i) => gridCols[i % nCols].push(id));
    const gW = gridCols.map((c) => Math.max(...c.map((i) => sizeOf(i).w)));
    const gH = gridCols.map((c) => c.reduce((s, i) => s + sizeOf(i).h, 0) + Math.max(0, c.length - 1) * GAP_ROW);
    const linkedW = colW.reduce((s, w) => s + w, 0) + Math.max(0, cols.length - 1) * GAP_COL;
    const looseW = gW.reduce((s, w) => s + w, 0) + Math.max(0, nCols - 1) * 22;
    const height = Math.max(0, ...colH, ...gH);
    let x = 0;
    cols.forEach((col, c) => {
      let y = (height - colH[c]) / 2;
      for (const id of col) {
        at.set(id, { x, y });
        y += sizeOf(id).h + GAP_ROW;
      }
      x += colW[c] + GAP_COL;
    });
    const startLoose = cols.length ? linkedW + GAP_COL : 0;
    let gx = startLoose;
    gridCols.forEach((col, c) => {
      let y = 0;
      for (const id of col) {
        at.set(id, { x: gx, y });
        y += sizeOf(id).h + GAP_ROW;
      }
      gx += gW[c] + 22;
    });
    return { w: Math.max(1, startLoose + looseW), h: Math.max(1, height), at };
  };

  function sizeOf(id: string): { w: number; h: number } {
    const hit = sizes.get(id);
    if (hit) return hit;
    const n = tree.nodes.get(id)!;
    let s: { w: number; h: number };
    if (isOpen(id)) {
      const p = arrange(id, n.children);
      plans.set(id, p);
      s = { w: p.w + PAD * 2, h: p.h + HEAD + PAD * 2 };
    } else s = leafSize(n.kind);
    sizes.set(id, s);
    return s;
  }

  const place = (id: string, x: number, y: number, d: number) => {
    const s = sizeOf(id);
    boxes.set(id, { x, y, w: s.w, h: s.h });
    depth.set(id, d);
    if (isOpen(id)) {
      frames.add(id);
      const p = plans.get(id)!;
      for (const [cid, o] of p.at) place(cid, x + PAD + o.x, y + HEAD + PAD + o.y, d + 1);
    }
  };
  const rootPlan = arrange(null, tree.roots);
  for (const [id, o] of rootPlan.at) place(id, o.x, o.y, 0);

  const used = new Set<string>();
  for (const e of edges) {
    used.add(e.from);
    used.add(e.to);
  }
  const loose = new Set<string>();
  for (const id of boxes.keys()) if (!frames.has(id) && !used.has(id)) loose.add(id);
  return { boxes, frames, depth, loose, width: rootPlan.w, height: rootPlan.h };
}
