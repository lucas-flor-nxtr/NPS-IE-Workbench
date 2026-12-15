// Cenários Yamazumi no SharePoint (lista Yamazumi-048bfb). Uma linha por cenário; os dados ficam em JSON.
import { useQuery } from "@tanstack/react-query";
import { Yamazumi_048bfbService } from "../../generated/services/Yamazumi_048bfbService";
import { analyzeScenario, parseData, type YamazumiData } from "./yamazumi-domain";
import { newScenarioKey } from "./scenario-store";

export type YStatus = "rascunho" | "revisao" | "aprovado" | "obsoleto";
export interface YScenario {
  id?: number;
  key: string;
  plant: string;
  line: string;
  cell: string;
  name: string;
  description: string;
  status: YStatus;
  revision: number;
  lineage: string;
  targetCt: number | null;
  data: YamazumiData;
  ctSeconds: number | null;
  efficiency: number | null;
  modifiedBy: string;
  modified: string;
}
const esc = (s: string) => s.replace(/'/g, "''");
const asStatus = (s: unknown): YStatus => (s === "revisao" || s === "aprovado" || s === "obsoleto" ? s : "rascunho");

function fromRow(x: Record<string, unknown>): YScenario {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    id: Number(x.ID),
    key: String(x.Chave ?? ""),
    plant: String(x.Planta ?? ""),
    line: String(x.Linha ?? ""),
    cell: String(x.Celula ?? ""),
    name: String(x.Title ?? ""),
    description: String(x.Descricao ?? ""),
    status: asStatus(x.Status),
    revision: n(x.Revisao) ?? 1,
    lineage: String(x.Linhagem ?? x.Chave ?? ""),
    targetCt: n(x.CTAlvo),
    data: parseData(x.Dados),
    ctSeconds: n(x.CTCenario),
    efficiency: n(x.Eficiencia),
    modifiedBy: String(x.ModificadoPorNome ?? ""),
    modified: String(x.Modified ?? ""),
  };
}

export async function fetchYScenarios(plant: string): Promise<YScenario[]> {
  const out: YScenario[] = [];
  let skipToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await Yamazumi_048bfbService.getAll({ filter: `Planta eq '${esc(plant)}'`, maxPageSize: 500, skipToken });
    if (!r.success) throw r.error;
    out.push(...(r.data ?? []).map((x) => fromRow(x as unknown as Record<string, unknown>)));
    skipToken = (r as { skipToken?: string }).skipToken;
    if (!skipToken) break;
  }
  return out;
}
export async function fetchYScenario(key: string): Promise<YScenario | null> {
  const r = await Yamazumi_048bfbService.getAll({ filter: `Chave eq '${esc(key)}'`, top: 1 });
  if (!r.success) throw r.error;
  const x = r.data?.[0];
  return x ? fromRow(x as unknown as Record<string, unknown>) : null;
}
export const yListKey = (plant: string) => ["yamazumi", plant];
export const yKey = (key: string) => ["yamazumi-cenario", key];
export const useYScenarios = (plant: string) => useQuery({ queryKey: yListKey(plant), queryFn: () => fetchYScenarios(plant), enabled: !!plant });
export const useYScenario = (key: string) => useQuery({ queryKey: yKey(key), queryFn: () => fetchYScenario(key), enabled: !!key });

export function summaryOf(s: Pick<YScenario, "data" | "targetCt">) {
  const a = analyzeScenario(s.data, s.targetCt);
  const v = a.ct ? a.views[a.ct.viewIndex] : null;
  return { ctSeconds: a.ct?.ctSeconds ?? null, efficiency: v?.analysis.efficiency ?? null };
}

export async function saveYScenario(s: YScenario, by: string): Promise<YScenario> {
  const sum = summaryOf(s);
  const fields = {
    Title: s.name.trim(),
    Chave: s.key,
    Planta: s.plant,
    Linha: s.line,
    Celula: s.cell.trim(),
    Descricao: s.description,
    Status: s.status,
    Revisao: s.revision,
    Linhagem: s.lineage || s.key,
    CTAlvo: s.targetCt ?? undefined,
    CTCenario: sum.ctSeconds ?? undefined,
    Eficiencia: sum.efficiency ?? undefined,
    Operadores: s.data.operators.length,
    Dados: JSON.stringify(s.data),
    ModificadoPorNome: by,
  };
  const r = s.id ? await Yamazumi_048bfbService.update(String(s.id), fields as never) : await Yamazumi_048bfbService.create(fields as never);
  if (!r.success) throw r.error;
  return { ...s, ...sum, id: s.id ?? Number((r.data as { ID?: number } | undefined)?.ID), modifiedBy: by };
}
export async function deleteYScenario(id: number) {
  await Yamazumi_048bfbService.delete(String(id));
}
export const newYKey = () => newScenarioKey().replace(/^d-/, "y-");
