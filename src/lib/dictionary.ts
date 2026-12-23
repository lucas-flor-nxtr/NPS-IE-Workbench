// Dicionário (cadastros) por planta: linhas, células, famílias e máquinas.
// Compartilhado pelos módulos WIP Buffer e Yamazumi. Cada planta tem o seu.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Cadastros_048bfbService } from "../../generated/services/Cadastros_048bfbService";
import { Dimensionamentos_048bfbService } from "../../generated/services/Dimensionamentos_048bfbService";
import { Modelos_048bfbService } from "../../generated/services/Modelos_048bfbService";
import { Maquinas_048bfbService } from "../../generated/services/Maquinas_048bfbService";
import { canEdit, isAdmin, type Me } from "./access";
import { hasCell, replaceCell } from "./cells";
import { isDemoName } from "./demo-name";

export type DictKind = "linha" | "celula" | "modelo" | "maquina";
export const DICT_KINDS: { id: DictKind; label: string; plural: string }[] = [
  { id: "linha", label: "Line", plural: "Lines" },
  { id: "celula", label: "Cell", plural: "Cells" },
  { id: "modelo", label: "Family", plural: "Families" },
  { id: "maquina", label: "Machine", plural: "Machines" },
];
/** O que a tela dos Cadastros mostra: a linha não é usada (o fluxo é uma rede de células e máquinas). Dados antigos de linha ficam no banco, só não aparecem. */
export const VISIBLE_KINDS = DICT_KINDS.filter((k) => k.id !== "linha");
export interface DictItem {
  id: number;
  plant: string;
  kind: DictKind;
  name: string;
  parent: string; // célula → linha; máquina → célula (opcional)
  active: boolean;
  oee: number | null;
  changeoverMin: number | null;
  createdBy: string;
}

const asKind = (v: unknown): DictKind | null => (v === "linha" || v === "celula" || v === "modelo" || v === "maquina" ? v : null);
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const esc = (s: string) => s.replace(/'/g, "''");

export async function fetchDictionary(plant: string): Promise<DictItem[]> {
  const out: DictItem[] = [];
  let skipToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await Cadastros_048bfbService.getAll({ filter: `Planta eq '${esc(plant)}'`, maxPageSize: 500, skipToken });
    if (!r.success) throw r.error;
    for (const x of r.data ?? []) {
      const kind = asKind(x.Tipo?.Value);
      if (!kind || !x.Title?.trim()) continue;
      out.push({
        id: Number(x.ID),
        plant: String(x.Planta ?? ""),
        kind,
        name: x.Title.trim(),
        parent: String(x.Pai ?? "").trim(),
        active: x.Ativo !== false,
        oee: typeof x.OEE === "number" ? x.OEE : null,
        changeoverMin: typeof x.ChangeoverMin === "number" ? x.ChangeoverMin : null,
        createdBy: String(x.CriadoPorNome ?? ""),
      });
    }
    skipToken = (r as { skipToken?: string }).skipToken;
    if (!skipToken) break;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export const dictKey = (plant: string) => ["dicionario", plant];
export function useDictionary(plant: string) {
  return useQuery({ queryKey: dictKey(plant), queryFn: () => fetchDictionary(plant), enabled: !!plant, staleTime: 60_000 });
}
export function useRefreshDictionary() {
  const qc = useQueryClient();
  return (plant: string) => qc.invalidateQueries({ queryKey: dictKey(plant) });
}

// Quem gere o dicionário (corrigir, juntar, desativar, excluir): admin e responsável da planta.
export const canManageDictionary = (me: Me | undefined, plant: string) =>
  isAdmin(me) || (me?.row?.role === "responsavel" && me.row.plants.includes(plant));
// Quem acrescenta itens (inclusive de dentro de um estudo): quem edita na planta.
export const canAddToDictionary = (me: Me | undefined, plant: string) => canEdit(me, plant);

export interface NewDictItem {
  kind: DictKind;
  name: string;
  parent?: string;
  oee?: number | null;
  changeoverMin?: number | null;
  /** não cria se já existir item deste tipo com o mesmo nome (ex.: unidade do estudo que é uma célula, não uma máquina) */
  skipIfKind?: DictKind;
}
function fieldsOf(plant: string, it: NewDictItem, by: string) {
  return {
    Title: it.name.trim(),
    Planta: plant,
    Tipo: { Value: it.kind },
    Pai: (it.parent ?? "").trim(),
    Ativo: true,
    ...(it.oee != null ? { OEE: it.oee } : {}),
    ...(it.changeoverMin != null ? { ChangeoverMin: it.changeoverMin } : {}),
    CriadoPorNome: by,
  };
}
export async function addDictItem(plant: string, it: NewDictItem, by: string) {
  if (isDemoName(it.name)) throw new Error("demo-name"); // dados de demonstração nunca entram no Master data
  const r = await Cadastros_048bfbService.create(fieldsOf(plant, it, by) as never);
  if (!r.success) throw r.error;
}
export async function updateDictItem(id: number, patch: Partial<{ name: string; parent: string; active: boolean; oee: number | null; changeoverMin: number | null }>) {
  const f: Record<string, unknown> = {};
  if (patch.name != null) f.Title = patch.name.trim();
  if (patch.parent != null) f.Pai = patch.parent.trim();
  if (patch.active != null) f.Ativo = patch.active;
  if (patch.oee !== undefined) f.OEE = patch.oee;
  if (patch.changeoverMin !== undefined) f.ChangeoverMin = patch.changeoverMin;
  const r = await Cadastros_048bfbService.update(String(id), f as never);
  if (!r.success) throw r.error;
}
export async function deleteDictItem(id: number) {
  await Cadastros_048bfbService.delete(String(id));
}

/** Acrescenta ao dicionário o que um estudo usa e ainda não existe (por nome, sem diferenciar maiúsculas). */
export async function ensureInDictionary(plant: string, items: NewDictItem[], by: string): Promise<number> {
  // nomes de demonstração (DEMO…) nunca entram no Master data; a célula-mãe DEMO é descartada, a máquina fica sem célula
  const clean = items.filter((i) => i.name.trim() && !isDemoName(i.name)).map((i) => (i.parent && isDemoName(i.parent) ? { ...i, parent: "" } : i));
  if (!plant || !clean.length) return 0;
  const have = await fetchDictionary(plant);
  const missing: NewDictItem[] = [];
  for (const it of clean) {
    if (it.skipIfKind && have.some((x) => x.kind === it.skipIfKind && sameName(x.name, it.name))) continue;
    const dup = (x: { kind: DictKind; name: string }) => x.kind === it.kind && sameName(x.name, it.name);
    if (!have.some(dup) && !missing.some(dup)) missing.push(it);
  }
  for (const it of missing) await addDictItem(plant, it, by);
  return missing.length;
}

// ---------- uso nos estudos ----------
export interface Usage {
  studies: { key: string; name: string }[];
}
async function all<T>(fn: (o: { filter?: string; maxPageSize: number; skipToken?: string }) => Promise<{ success: boolean; data?: T[]; error?: unknown }>, filter?: string) {
  const out: T[] = [];
  let skipToken: string | undefined;
  for (let i = 0; i < 40; i++) {
    const r = await fn({ filter, maxPageSize: 500, skipToken });
    if (!r.success) throw r.error;
    out.push(...(r.data ?? []));
    skipToken = (r as { skipToken?: string }).skipToken;
    if (!skipToken) break;
  }
  return out;
}
type Row = Record<string, unknown> & { ID?: number };
export interface PlantRefs {
  studies: Row[];
  models: Row[];
  machines: Row[];
}
export async function plantRefs(plant: string): Promise<PlantRefs> {
  const studies = await all<Row>((o) => Dimensionamentos_048bfbService.getAll(o) as never, `Planta eq '${esc(plant)}'`);
  const keys = new Set(studies.map((s) => String(s.Chave ?? "")));
  const inPlant = (r: Row) => keys.has(String(r.ChaveDimensionamento ?? ""));
  const [models, machines] = await Promise.all([
    all<Row>((o) => Modelos_048bfbService.getAll(o) as never),
    all<Row>((o) => Maquinas_048bfbService.getAll(o) as never),
  ]);
  return { studies, models: models.filter(inPlant), machines: machines.filter(inPlant) };
}
export async function fetchUsage(plant: string): Promise<(kind: DictKind, name: string) => Usage> {
  const refs = await plantRefs(plant);
  const title = new Map(refs.studies.map((s) => [String(s.Chave ?? ""), String(s.Title ?? "")]));
  return (kind, name) => {
    const keys = new Set<string>();
    if (kind === "celula") for (const s of refs.studies) if (hasCell(String(s.Celula ?? ""), name)) keys.add(String(s.Chave));
    if (kind === "modelo") for (const m of refs.models) if (sameName(String(m.Title ?? ""), name)) keys.add(String(m.ChaveDimensionamento));
    if (kind === "maquina") for (const m of refs.machines) if (sameName(String(m.Title ?? ""), name)) keys.add(String(m.ChaveDimensionamento));
    return { studies: [...keys].map((k) => ({ key: k, name: title.get(k) ?? k })) };
  };
}
export const usageKey = (plant: string) => ["dicionario-uso", plant];

/** Troca o nome em todos os estudos da planta (renomear ou juntar duplicados). Linhas não aparecem nos estudos. */
export async function renameInStudies(plant: string, kind: DictKind, from: string, to: string): Promise<number> {
  if (kind === "linha" || from.trim() === to.trim()) return 0;
  const refs = await plantRefs(plant);
  let n = 0;
  const jobs: Promise<unknown>[] = [];
  if (kind === "celula")
    for (const s of refs.studies)
      if (hasCell(String(s.Celula ?? ""), from)) {
        jobs.push(Dimensionamentos_048bfbService.update(String(s.ID), { Celula: replaceCell(String(s.Celula ?? ""), from, to) } as never));
        n++;
      }
  if (kind === "modelo")
    for (const m of refs.models) if (sameName(String(m.Title ?? ""), from)) {
      jobs.push(Modelos_048bfbService.update(String(m.ID), { Title: to.trim() } as never));
      n++;
    }
  if (kind === "maquina")
    for (const m of refs.machines) if (sameName(String(m.Title ?? ""), from)) {
      jobs.push(Maquinas_048bfbService.update(String(m.ID), { Title: to.trim() } as never));
      n++;
    }
  const res = await Promise.all(jobs);
  if (res.some((r) => (r as { success?: boolean })?.success === false)) throw new Error("rename-failed");
  return n;
}
