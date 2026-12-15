// Dados de demonstração: tudo leva o prefixo "DEMO" e pode ser removido sem tocar nos dados reais.
import { addDictItem, deleteDictItem, fetchDictionary, type NewDictItem } from "./dictionary";
import { uid, type ActivityType, type ValueCategory, type YamazumiData } from "./yamazumi-domain";
import { deleteYScenario, fetchYScenarios, newYKey, saveYScenario, type YStatus } from "./yamazumi-store";

export const DEMO = "DEMO";
export const isDemo = (name: string) => name.trim().toUpperCase().startsWith(DEMO);

type Row = [number, string, ValueCategory, ActivityType, Record<string, number>];
const M100 = "DEMO Model 100", M200 = "DEMO Model 200", MX = "DEMO Model X", MY = "DEMO Model Y";
const one = (m: string, t: number) => ({ [m]: t });
const BASE: [number, string, ValueCategory, ActivityType, number][] = [
  [1, "Pick housing", "NNVA", "MANUAL", 4], [1, "Fit bearing", "VA", "MANUAL", 18], [1, "Press bearing", "VA", "MACHINE", 12], [1, "Walk to bench B", "NVA", "WALK", 3],
  [2, "Screw 4x M6", "VA", "MANUAL", 28], [2, "Pick screws", "NNVA", "MANUAL", 6], [2, "Wait for part", "NVA", "WAIT", 5],
  [3, "Apply grease", "VA", "MANUAL", 15], [3, "Check torque", "NNVA", "MANUAL", 12], [3, "Search for tool", "NVA", "MANUAL", 4], [3, "Fit cover", "VA", "MANUAL", 20],
  [4, "Leak test", "VA", "MACHINE", 20], [4, "Load part in tester", "NNVA", "MANUAL", 8], [4, "Unload part", "NNVA", "MANUAL", 6], [4, "Marking rework", "NVA", "MANUAL", 7], [4, "Label", "VA", "MANUAL", 10],
  [5, "Pack", "VA", "MANUAL", 22], [5, "Change box", "NNVA", "MANUAL", 9], [5, "Walk to pallet", "NVA", "WALK", 6],
];
const SIX: Row[] = BASE.map(([o, n, c, a, t]) => [n === "Fit cover" ? 6 : n === "Pack" || n === "Change box" || n === "Walk to pallet" ? 5 : o, n, c, a, one(M100, t)] as Row);
SIX.push([6, "Final check", "NNVA", "MANUAL", one(M100, 5)]);
const MIX: Row[] = [
  [1, "Pick part", "NNVA", "MANUAL", { [MX]: 5, [MY]: 5 }], [1, "Fit bracket", "VA", "MANUAL", { [MX]: 10, [MY]: 20 }],
  [2, "Weld", "VA", "MANUAL", { [MX]: 30, [MY]: 40 }], [2, "Grind (model Y only)", "NVA", "MANUAL", { [MY]: 10 }],
  [3, "Inspect", "NNVA", "MANUAL", { [MX]: 12, [MY]: 12 }], [3, "Pack", "VA", "MANUAL", { [MX]: 15, [MY]: 15 }],
];
const OVER: Row[] = [
  [1, "Load", "NNVA", "MANUAL", { [M100]: 6, [M200]: 8 }], [1, "Assemble", "VA", "MANUAL", { [M100]: 25, [M200]: 33 }],
  [2, "Screw", "VA", "MANUAL", { [M100]: 30, [M200]: 28 }], [3, "Test", "VA", "MACHINE", { [M100]: 18, [M200]: 18 }],
  [3, "Inspect", "NNVA", "MANUAL", { [M100]: 20, [M200]: 22 }], [4, "Pack", "VA", "MANUAL", { [M100]: 24, [M200]: 41 }],
];

function data(ops: number, rows: Row[], mode: YamazumiData["modelMode"], models: [string, number][]): YamazumiData {
  const operators = Array.from({ length: ops }, (_, i) => ({ id: uid(), label: `Op ${i + 1}` }));
  return {
    modelMode: mode,
    models: models.map(([model, mixPercent]) => ({ model, mixPercent })),
    operators,
    elements: rows.map((r) => ({ id: uid(), operatorId: operators[r[0] - 1].id, name: r[1], valueCategory: r[2], activityType: r[3], times: r[4] })),
  };
}

export async function generateDemo(plant: string, by: string) {
  const dict: NewDictItem[] = [
    { kind: "linha", name: "DEMO Line 1" },
    { kind: "linha", name: "DEMO Line 2" },
    { kind: "celula", name: "DEMO Cell 1.1", parent: "DEMO Line 1" },
    { kind: "celula", name: "DEMO Cell 1.2", parent: "DEMO Line 1" },
    { kind: "celula", name: "DEMO Cell 2.1", parent: "DEMO Line 2" },
    ...[M100, M200, MX, MY].map((name) => ({ kind: "modelo" as const, name })),
  ];
  const have = await fetchDictionary(plant);
  for (const it of dict) if (!have.some((h) => h.kind === it.kind && h.name === it.name)) await addDictItem(plant, it, by);
  const sc: [string, string, string, YStatus, number | null, YamazumiData, string][] = [
    ["DEMO 5 operators", "DEMO Cell 1.1", "DEMO Line 1", "aprovado", 60, data(5, BASE.map(([o, n, c, a, t]) => [o, n, c, a, one(M100, t)] as Row), "SINGLE", [[M100, 100]]), "Standard volume"],
    ["DEMO 6 operators", "DEMO Cell 1.1", "DEMO Line 1", "rascunho", 45, data(6, SIX, "SINGLE", [[M100, 100]]), "High volume: cover moved to an extra station"],
    ["DEMO Models 100 and 200", "DEMO Cell 1.2", "DEMO Line 1", "revisao", 40, data(4, OVER, "OVERLAY", [[M100, 100], [M200, 100]]), "Two models in the same cell"],
    ["DEMO Mix 60/40", "DEMO Cell 2.1", "DEMO Line 2", "rascunho", 40, data(3, MIX, "WEIGHTED_MIX", [[MX, 60], [MY, 40]]), "Model X 60% and model Y 40%"],
  ];
  const existing = await fetchYScenarios(plant);
  let n = 0;
  for (const [name, cell, line, status, target, d, desc] of sc) {
    if (existing.some((e) => e.name === name)) continue;
    const key = newYKey();
    await saveYScenario({ key, plant, line, cell, name, description: desc, status, revision: 1, lineage: key, targetCt: target, data: d, ctSeconds: null, efficiency: null, modifiedBy: by, modified: "" }, by);
    n++;
  }
  return n;
}

export async function removeDemo(plant: string) {
  const scs = (await fetchYScenarios(plant)).filter((s) => isDemo(s.name));
  for (const s of scs) if (s.id) await deleteYScenario(s.id);
  const items = (await fetchDictionary(plant)).filter((i) => isDemo(i.name));
  for (const i of items) await deleteDictItem(i.id);
  return scs.length + items.length;
}
