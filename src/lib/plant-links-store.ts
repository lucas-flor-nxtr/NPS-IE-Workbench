// Ligações do fluxograma da planta (Master data) desenhadas à mão, guardadas na tabela FluxoPlanta
// (uma linha por ligação: Planta, De, Para, Familias). Todos que veem a planta enxergam as mesmas ligações;
// quem edita a planta cria e remove. A parte pura (conversões e diferença) está em plant-links.ts.
import { useQuery } from "@tanstack/react-query";
import { FluxoPlanta_048bfbService } from "../../generated/services/FluxoPlanta_048bfbService";
import type { PlantLink } from "./plant-flow-graph";
import { diffLinks, linkToFields, rowToLink, type StoredLink } from "./plant-links";

export type { StoredLink };
const esc = (s: string) => s.replace(/'/g, "''");

export async function fetchPlantLinks(plant: string): Promise<StoredLink[]> {
  const out: StoredLink[] = [];
  let skipToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await FluxoPlanta_048bfbService.getAll({ filter: `Planta eq '${esc(plant)}'`, maxPageSize: 500, skipToken });
    if (!r.success) throw r.error;
    for (const x of r.data ?? []) {
      const link = rowToLink(x);
      if (link) out.push({ id: Number(x.ID), link });
    }
    skipToken = (r as { skipToken?: string }).skipToken;
    if (!skipToken) break;
  }
  return out;
}

/** Grava a diferença e devolve as linhas como ficaram (com os ids novos). */
export async function savePlantLinks(plant: string, stored: StoredLink[], next: PlantLink[], by: string): Promise<StoredLink[]> {
  const d = diffLinks(stored, next);
  const gone = new Set(d.remove);
  const result: StoredLink[] = stored.filter((s) => !gone.has(s.id)).map((s) => d.update.find((u) => u.id === s.id) ?? s);
  for (const id of d.remove) await FluxoPlanta_048bfbService.delete(String(id));
  for (const u of d.update) {
    const r = await FluxoPlanta_048bfbService.update(String(u.id), linkToFields(plant, u.link, by) as never);
    if (!r.success) throw r.error;
  }
  for (const l of d.add) {
    const r = await FluxoPlanta_048bfbService.create(linkToFields(plant, l, by) as never);
    if (!r.success) throw r.error;
    result.push({ id: Number(r.data?.ID), link: l });
  }
  return result;
}

export const plantLinksKey = (plant: string) => ["plant-links", plant];
export function usePlantLinks(plant: string) {
  return useQuery({ queryKey: plantLinksKey(plant), queryFn: () => fetchPlantLinks(plant), enabled: !!plant, staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false });
}
