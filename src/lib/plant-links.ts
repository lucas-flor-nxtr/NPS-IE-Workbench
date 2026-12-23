// Parte pura das ligações do fluxograma da planta (tabela FluxoPlanta): conversões e diferença entre o gravado e o desejado.
import type { PlantLink } from "./plant-flow-graph";
import { parseLinks } from "./plant-tree";

export interface StoredLink {
  id: number;
  link: PlantLink;
}

const famsKey = (l: PlantLink) => [...(l.families ?? [])].sort().join("\u0001");
export const sameLink = (a: PlantLink, b: PlantLink) => a.from === b.from && a.to === b.to;

/** Uma linha da tabela → ligação (nunca confia no formato guardado). */
export function rowToLink(row: { De?: unknown; Para?: unknown; Familias?: unknown }): PlantLink | null {
  let families: unknown = [];
  try {
    const raw = String(row.Familias ?? "").trim();
    if (raw) families = JSON.parse(raw);
  } catch {
    families = [];
  }
  return parseLinks(JSON.stringify([{ from: String(row.De ?? ""), to: String(row.Para ?? ""), families }]))[0] ?? null;
}

/** Ligação → colunas da tabela. */
export function linkToFields(plant: string, link: PlantLink, by: string) {
  return {
    Title: `${link.from} > ${link.to}`.slice(0, 200),
    Planta: plant,
    De: link.from,
    Para: link.to,
    Familias: link.families?.length ? JSON.stringify(link.families) : "",
    CriadoPorNome: by,
  };
}

/** O que criar, atualizar e apagar para que a tabela fique igual a `next` (linhas repetidas do mesmo par são apagadas). */
export function diffLinks(stored: StoredLink[], next: PlantLink[]): { add: PlantLink[]; update: StoredLink[]; remove: number[] } {
  const add: PlantLink[] = [];
  const update: StoredLink[] = [];
  const remove: number[] = [];
  const kept = new Map<string, StoredLink>();
  for (const s of stored) {
    const k = `${s.link.from}\u0002${s.link.to}`;
    if (kept.has(k)) remove.push(s.id);
    else kept.set(k, s);
  }
  const wanted = new Set<string>();
  for (const l of next) {
    const k = `${l.from}\u0002${l.to}`;
    wanted.add(k);
    const cur = kept.get(k);
    if (!cur) add.push(l);
    else if (famsKey(cur.link) !== famsKey(l)) update.push({ id: cur.id, link: l });
  }
  for (const [k, s] of kept) if (!wanted.has(k)) remove.push(s.id);
  return { add, update, remove };
}
