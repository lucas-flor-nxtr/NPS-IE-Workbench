// Catálogo de divisões e plantas. A lista oficial fica na lista "Plantas" do SharePoint e é mantida
// por um Admin (Master data → Divisions and plants). Enquanto ela estiver vazia ou indisponível,
// vale a lista padrão abaixo, para o app nunca ficar sem plantas. Estudos, cenários e acessos se
// ligam à planta só pelo código (ex. "89"), por isso renomear ou mover de divisão é seguro.
import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plantas_048bfbService } from "../../generated/services/Plantas_048bfbService";

export interface PlantRec {
  /** Código da planta, ex. "89". Chave de ligação com estudos, cenários e acessos. */
  code: string;
  name: string;
  division: string;
  active: boolean;
  /** ID do item na lista do SharePoint; ausente na lista padrão embutida. */
  id?: number;
}

const p = (code: string, name: string, division: string): PlantRec => ({ code, name, division, active: true });

export const DEFAULT_PLANTS: PlantRec[] = [
  p("03", "Saginaw", "US"),
  p("04", "Saginaw", "US"),
  p("06", "Saginaw", "US"),
  p("07", "Saginaw", "US"),
  p("20", "Changshu", "APAC"),
  p("21", "Changshu", "APAC"),
  p("29", "Thailand", "APAC"),
  p("51", "Suzhou", "APAC"),
  p("52", "Zhuozhou", "APAC"),
  p("53", "Suzhou", "APAC"),
  p("54", "Wuhu", "APAC"),
  p("55", "Wuhan", "APAC"),
  p("57", "Liuzhou", "APAC"),
  p("58", "Chongqing", "APAC"),
  p("81", "Bangalore", "APAC"),
  p("83", "Pune", "APAC"),
  p("84", "Chennai", "APAC"),
  p("61", "Juarez", "Mexico"),
  p("63", "Queretaro", "Mexico"),
  p("65", "Queretaro", "Mexico"),
  p("66", "Queretaro", "Mexico"),
  p("68", "Juarez", "Mexico"),
  p("77", "Tychy", "EMEASA"),
  p("78", "Kenitra", "EMEASA"),
  p("79", "Gliwice", "EMEASA"),
  p("87", "Camaçari", "EMEASA"),
  p("88", "Porto Real", "EMEASA"),
  p("89", "Porto Alegre", "EMEASA"),
];

// Ordem em que as divisões aparecem; divisões novas entram depois, em ordem alfabética.
const DIVISION_ORDER = ["APAC", "EMEASA", "US", "Mexico"];

// ---------- armazenamento em memória (reativo) ----------
let catalog: PlantRec[] = DEFAULT_PLANTS;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export function setCatalog(next: PlantRec[]) {
  catalog = next;
  listeners.forEach((l) => l());
}
export const getCatalog = () => catalog;
/** Re-renderiza o componente quando o catálogo muda. */
export function useCatalog(): PlantRec[] {
  return useSyncExternalStore(subscribe, getCatalog);
}

// ---------- consultas ----------
const byCode = (code: string) => catalog.find((x) => x.code === code.trim());
export const allCodes = (): string[] => catalog.map((x) => x.code);
export const activeCodes = (): string[] => catalog.filter((x) => x.active).map((x) => x.code);
export const plantName = (code: string) => byCode(code)?.name ?? "";
export const divisionOf = (code: string) => byCode(code)?.division ?? "";
/** Rótulo no formato "89/Porto Alegre". */
export const plantLabel = (code: string) => {
  const r = byCode(code);
  return r ? `${r.code}/${r.name}` : code || "—";
};
export function sortDivisions(names: string[]): string[] {
  const rank = (d: string) => {
    const i = DIVISION_ORDER.findIndex((x) => x.toLowerCase() === d.toLowerCase());
    return i < 0 ? DIVISION_ORDER.length : i;
  };
  return [...new Set(names)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
/** Divisões das plantas indicadas (por código), na ordem de exibição. */
export const divisionsOf = (codes: string[]): string[] =>
  sortDivisions(codes.map((c) => divisionOf(c)).filter(Boolean));
/** Códigos das plantas indicadas que pertencem à divisão, ordenados por código. */
export const plantsInDivision = (division: string, codes: string[]): string[] =>
  codes.filter((c) => divisionOf(c) === division).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
/** Todas as plantas, ativas ou não, agrupadas por divisão (para a tela de administração e a de acessos). */
export function groupByDivision(list: PlantRec[]): { division: string; plants: PlantRec[] }[] {
  return sortDivisions(list.map((x) => x.division)).map((division) => ({
    division,
    plants: list.filter((x) => x.division === division).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
  }));
}

// ---------- SharePoint ----------
export const PLANTS_KEY = ["plants"];
const toRec = (x: { ID?: number; Title?: string; Nome?: string; Divisao?: string; Ativo?: boolean }): PlantRec => ({
  id: Number(x.ID),
  code: String(x.Title ?? "").trim(),
  name: String(x.Nome ?? "").trim(),
  division: String(x.Divisao ?? "").trim(),
  active: x.Ativo !== false,
});

export async function fetchPlants(): Promise<PlantRec[]> {
  const r = await Plantas_048bfbService.getAll({ top: 500 });
  if (!r.success) throw r.error;
  return (r.data ?? []).map(toRec).filter((x) => x.code && x.division);
}

/** Carrega o catálogo do SharePoint e o publica para o app todo. Montar uma vez, no shell. */
export function usePlantCatalogLoader() {
  const q = useQuery({ queryKey: PLANTS_KEY, queryFn: fetchPlants, staleTime: 5 * 60_000, retry: 1 });
  useEffect(() => {
    // Lista vazia ou indisponível: mantém a lista padrão embutida.
    if (q.data) setCatalog(q.data.length ? q.data : DEFAULT_PLANTS);
  }, [q.data]);
  return q;
}

export type PlantInput = { code: string; name: string; division: string; active: boolean };
const toFields = (x: PlantInput) => ({ Title: x.code.trim(), Nome: x.name.trim(), Divisao: x.division.trim(), Ativo: x.active });

export async function createPlant(x: PlantInput) {
  const r = await Plantas_048bfbService.create(toFields(x));
  if (!r.success) throw r.error;
}
export async function updatePlant(id: number, x: Partial<PlantInput>) {
  const f: Record<string, string | boolean> = {};
  if (x.name != null) f.Nome = x.name.trim();
  if (x.division != null) f.Divisao = x.division.trim();
  if (x.active != null) f.Ativo = x.active;
  const r = await Plantas_048bfbService.update(String(id), f);
  if (!r.success) throw r.error;
}
export async function deletePlant(id: number) {
  await Plantas_048bfbService.delete(String(id));
}
/** Grava a lista padrão no SharePoint (uma vez), pulando códigos que já existem. */
export async function loadDefaultPlants(existing: PlantRec[]) {
  const have = new Set(existing.map((x) => x.code));
  for (const x of DEFAULT_PLANTS) if (!have.has(x.code)) await createPlant(x);
}
