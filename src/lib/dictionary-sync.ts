// "Puxar do sistema": junta nos Cadastros da planta o que os estudos já guardados usam e ainda não está lá
// (linhas, células, modelos e máquinas dos estudos do WIP Buffer e dos cenários do Yamazumi).
import { splitCells } from "./cells";
import { ensureInDictionary, plantRefs, sameName, type NewDictItem } from "./dictionary";
import { isDemo } from "./yamazumi-demo";
import { fetchYScenarios } from "./yamazumi-store";

export async function collectFromStudies(plant: string): Promise<NewDictItem[]> {
  const out: NewDictItem[] = [];
  const add = (it: NewDictItem) => {
    const name = it.name.trim();
    if (name && !isDemo(name) && !out.some((x) => x.kind === it.kind && sameName(x.name, name))) out.push({ ...it, name });
  };
  // Yamazumi primeiro: ele conhece a linha de cada célula e a célula de cada máquina.
  for (const sc of await fetchYScenarios(plant)) {
    if (isDemo(sc.name)) continue; // cenários de demonstração ficam de fora
    const cells = splitCells(sc.cell);
    if (sc.line) add({ kind: "linha", name: sc.line });
    for (const c of cells) add({ kind: "celula", name: c, parent: sc.line });
    for (const m of sc.data.models) add({ kind: "modelo", name: m.model });
    for (const e of sc.data.elements) if (e.machine) add({ kind: "maquina", name: e.machine, parent: cells[0] ?? "" });
  }
  const refs = await plantRefs(plant);
  for (const s of refs.studies) for (const c of splitCells(String(s.Celula ?? ""))) add({ kind: "celula", name: c });
  for (const m of refs.models) add({ kind: "modelo", name: String(m.Title ?? "") });
  for (const m of refs.machines) add({ kind: "maquina", name: String(m.Title ?? "") });
  return out;
}

/** Acrescenta aos Cadastros o que falta (por nome, sem duplicar). Devolve quantos itens novos entraram. */
export async function importFromStudies(plant: string, by: string): Promise<number> {
  return ensureInDictionary(plant, await collectFromStudies(plant), by);
}
