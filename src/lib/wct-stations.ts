// Estações provisórias vindas da importação do Excel (a planilha só traz o número da estação).
import type { YamazumiData } from "./yamazumi-domain";

export interface PendingStation {
  name: string;
  /** elementos que usam a estação */
  count: number;
  /** tempo do operador somado (sem máquina), no modelo indicado */
  seconds: number;
}

/** Estações provisórias do cenário, na ordem em que aparecem. */
export function pendingStations(d: YamazumiData, model: string | null): PendingStation[] {
  const out = new Map<string, PendingStation>();
  for (const e of d.elements) {
    const name = (e.machine ?? "").trim();
    if (!name || !e.machinePending) continue;
    const it = out.get(name) ?? { name, count: 0, seconds: 0 };
    it.count++;
    if (model && e.activityType !== "MACHINE") it.seconds += e.times[model] ?? 0;
    out.set(name, it);
  }
  return [...out.values()];
}

/** Troca o nome provisório pelo escolhido em todos os elementos e tira a marca de pendente. */
export function applyStationNames(d: YamazumiData, chosen: Record<string, string>): YamazumiData {
  for (const e of d.elements) {
    if (!e.machinePending || !e.machine) continue;
    const to = (chosen[e.machine] ?? "").trim();
    if (!to || to === e.machine) continue;
    e.machine = to;
    delete e.machinePending;
  }
  return d;
}
