// Carrega os estudos do WIP Buffer de uma planta (só leitura) para montar o fluxograma do Master data.
import { useQuery } from "@tanstack/react-query";
import { Dimensionamentos_048bfbService } from "../../generated/services/Dimensionamentos_048bfbService";
import { Etapas_048bfbService } from "../../generated/services/Etapas_048bfbService";
import { Fluxo_048bfbService } from "../../generated/services/Fluxo_048bfbService";
import { Maquinas_048bfbService } from "../../generated/services/Maquinas_048bfbService";
import { Modelos_048bfbService } from "../../generated/services/Modelos_048bfbService";
import { TemposCiclo_048bfbService } from "../../generated/services/TemposCiclo_048bfbService";
import { emptyRows, metaOfHeader, scenarioFromRows, settingsOfHeader, type ListRows, type SpRow } from "./scenario-store";
import type { StudyFlow } from "./plant-flow-graph";

type Page = { success: boolean; data?: unknown[]; error?: unknown; skipToken?: string };
type GetAll = (o: { filter?: string; maxPageSize: number; skipToken?: string }) => Promise<Page>;

async function all(fn: GetAll, filter?: string): Promise<SpRow[]> {
  const out: SpRow[] = [];
  let skipToken: string | undefined;
  for (let i = 0; i < 40; i++) {
    const r = await fn({ filter, maxPageSize: 500, skipToken });
    if (!r.success) throw r.error;
    out.push(...((r.data ?? []) as SpRow[]));
    skipToken = r.skipToken;
    if (!skipToken) break;
  }
  return out;
}
const esc = (s: string) => s.replace(/'/g, "''");
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Todos os estudos da planta como cenários do WIP Buffer. Lê as listas dos estudos uma vez e agrupa aqui. */
export async function fetchPlantStudies(plant: string): Promise<StudyFlow[]> {
  const headers = await all(Dimensionamentos_048bfbService.getAll as unknown as GetAll, `Planta eq '${esc(plant)}'`);
  const keys = new Set(headers.map((h) => str(h.Chave)).filter(Boolean));
  if (!keys.size) return [];
  const get = (svc: { getAll: unknown }) => all(svc.getAll as unknown as GetAll);
  const [etapas, modelos, maquinas, fluxo, tempos] = await Promise.all([
    get(Etapas_048bfbService),
    get(Modelos_048bfbService),
    get(Maquinas_048bfbService),
    get(Fluxo_048bfbService),
    get(TemposCiclo_048bfbService),
  ]);
  const byKey = new Map<string, ListRows>();
  const put = (list: keyof ListRows, rows: SpRow[]) => {
    for (const r of rows) {
      const k = str(r.ChaveDimensionamento);
      if (!keys.has(k)) continue;
      const bucket = byKey.get(k) ?? emptyRows();
      (bucket[list] as SpRow[]).push(r);
      byKey.set(k, bucket);
    }
  };
  put("etapas", etapas);
  put("modelos", modelos);
  put("maquinas", maquinas);
  put("fluxo", fluxo);
  put("tempos", tempos);
  const out: StudyFlow[] = [];
  for (const h of headers) {
    const key = str(h.Chave);
    const rows = byKey.get(key);
    if (!rows) continue;
    const meta = metaOfHeader(h);
    const settings = settingsOfHeader(h, str(h.Title) || "Study");
    out.push({ key, name: settings.name, status: meta.status ?? "rascunho", cell: meta.celula, sc: scenarioFromRows(rows, settings) });
  }
  return out;
}

export const plantFlowKey = (plant: string) => ["fluxo-planta", plant];
export function usePlantStudies(plant: string, enabled: boolean) {
  return useQuery({ queryKey: plantFlowKey(plant), queryFn: () => fetchPlantStudies(plant), enabled: enabled && !!plant, staleTime: 0, refetchOnMount: "always" });
}
