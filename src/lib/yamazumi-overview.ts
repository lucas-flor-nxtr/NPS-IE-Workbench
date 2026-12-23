// Visão da planta do Yamazumi: um trabalho por linha da tabela, com CT contra o alvo e eficiência. Funções puras.
import { analyzeScenario } from "./yamazumi-domain";
import { groupRevisions } from "./yamazumi-revisions";
import type { YScenario } from "./yamazumi-store";

export interface OverviewRow {
  s: YScenario;
  ct: number | null;
  /** CT − alvo (positivo = acima do alvo); null sem alvo */
  gap: number | null;
  efficiency: number | null;
  operators: number;
  minOperators: number | null;
}

/** Revisão que representa o trabalho: a aprovada mais nova; sem aprovada, a mais nova que não esteja obsoleta; senão a mais nova. */
export function representative(revs: YScenario[]): YScenario {
  const byRev = [...revs].sort((a, b) => b.revision - a.revision);
  return byRev.find((r) => r.status === "aprovado") ?? byRev.find((r) => r.status !== "obsoleto") ?? byRev[0];
}

export function overviewRows(list: YScenario[]): OverviewRow[] {
  return groupRevisions(list).map((revs) => {
    const s = representative(revs);
    const r = analyzeScenario(s.data, s.targetCt);
    const v = r.ct ? r.views[r.ct.viewIndex] : null;
    const ct = r.ct?.ctSeconds ?? null;
    return {
      s,
      ct,
      gap: ct !== null && s.targetCt ? ct - s.targetCt : null,
      efficiency: v?.analysis.efficiency ?? null,
      operators: s.data.operators.length,
      minOperators: v?.analysis.reduction?.minOperators ?? null,
    };
  });
}

export type OverviewSort = "gap" | "efficiency" | "cell";
/** Maior distância acima do alvo primeiro; menor eficiência primeiro; ou célula e nome. Sem valor vai para o fim. */
export function sortRows(rows: OverviewRow[], by: OverviewSort): OverviewRow[] {
  const nameCmp = (a: OverviewRow, b: OverviewRow) => a.s.cell.localeCompare(b.s.cell, undefined, { numeric: true }) || a.s.name.localeCompare(b.s.name);
  const num = (a: number | null, b: number | null, asc: boolean) => (a === null && b === null ? 0 : a === null ? 1 : b === null ? -1 : asc ? a - b : b - a);
  return [...rows].sort((a, b) => (by === "gap" ? num(a.gap, b.gap, false) : by === "efficiency" ? num(a.efficiency, b.efficiency, true) : 0) || nameCmp(a, b));
}
