import { recommend, analyzeScenario, moveElement, stackBlocks, type YamazumiData, type ValueCategory, type ActivityType } from "../src/lib/yamazumi-domain";
let ok = 0, fail = 0;
const near = (a: number | null | undefined, b: number, msg: string) => {
  if (a != null && Math.abs(a - b) < 0.05) ok++;
  else { fail++; console.log("FALHA", msg, a, "≠", b); }
};
type Row = [number, string, ValueCategory, ActivityType, Record<string, number>];
const make = (n: number, rows: Row[], mode: YamazumiData["modelMode"], models: [string, number][]): YamazumiData => ({
  modelMode: mode,
  models: models.map(([model, mixPercent]) => ({ model, mixPercent })),
  operators: Array.from({ length: n }, (_, i) => ({ id: `op${i + 1}`, label: `Op ${i + 1}` })),
  elements: rows.map((r, i) => ({ id: `e${i + 1}`, operatorId: `op${r[0]}`, name: r[1], valueCategory: r[2], activityType: r[3], times: r[4] })),
});
const M = (t: number) => ({ "100": t });
const EX: Row[] = [
  [1, "Pegar carcaça", "NNVA", "MANUAL", M(4)], [1, "Montar rolamento", "VA", "MANUAL", M(18)], [1, "Prensar rolamento", "VA", "MACHINE", M(12)], [1, "Caminhar", "NVA", "WALK", M(3)],
  [2, "Parafusar", "VA", "MANUAL", M(28)], [2, "Pegar parafusos", "NNVA", "MANUAL", M(6)], [2, "Aguardar", "NVA", "WAIT", M(5)],
  [3, "Graxa", "VA", "MANUAL", M(15)], [3, "Inspecionar", "NNVA", "MANUAL", M(12)], [3, "Procurar", "NVA", "MANUAL", M(4)], [3, "Montar tampa", "VA", "MANUAL", M(20)],
  [4, "Testar", "VA", "MACHINE", M(20)], [4, "Carregar", "NNVA", "MANUAL", M(8)], [4, "Descarregar", "NNVA", "MANUAL", M(6)], [4, "Retrabalho", "NVA", "MANUAL", M(7)], [4, "Etiquetar", "VA", "MANUAL", M(10)],
  [5, "Embalar", "VA", "MANUAL", M(22)], [5, "Trocar caixa", "NNVA", "MANUAL", M(9)], [5, "Caminhar palete", "NVA", "WALK", M(6)],
];
const d5 = make(5, EX, "SINGLE", [["100", 100]]);
const a = analyzeScenario(d5, 60).views[0].analysis;
near(a.bottleneck?.ctSeconds, 51, "gargalo 5 op");
near(a.totalContent, 183, "conteúdo total");
near((a.efficiency ?? 0) * 100, 71.8, "eficiência 5 op");
const moved = { ...d5, elements: moveElement(d5.elements, "e11", "op1") };
const b = analyzeScenario(moved, 60).views[0].analysis;
near(b.bottleneck?.ctSeconds, 45, "gargalo após mover tampa");
[45, 39, 31, 31, 37].forEach((c, i) => near(b.cycles[i].total, c, `ciclo op${i + 1} após mover`));
near((b.efficiency ?? 0) * 100, 81.3, "eficiência após mover");
near(a.reduction?.minOperators, 4, "mínimo de operadores com alvo 60 s");
const MIX: Row[] = [
  [1, "Pegar", "NNVA", "MANUAL", { X: 5, Y: 5 }], [1, "Montar suporte", "VA", "MANUAL", { X: 10, Y: 20 }],
  [2, "Soldar", "VA", "MANUAL", { X: 30, Y: 40 }], [2, "Esmerilhar", "NVA", "MANUAL", { Y: 10 }],
  [3, "Inspecionar", "NNVA", "MANUAL", { X: 12, Y: 12 }], [3, "Embalar", "VA", "MANUAL", { X: 15, Y: 15 }],
];
const mix = analyzeScenario(make(3, MIX, "WEIGHTED_MIX", [["X", 60], ["Y", 40]]), 40);
near(mix.views[0].elements[1].seconds, 14, "montar suporte no mix");
near(mix.ct?.ctSeconds, 38, "gargalo do mix");
const ov = analyzeScenario(make(3, MIX, "OVERLAY", [["X", 100], ["Y", 100]]), null);
near(ov.ct?.ctSeconds, 50, "CT do cenário = maior entre modelos");
near(ov.ct?.viewIndex, 1, "modelo Y define o CT");
const bad = analyzeScenario(make(3, MIX, "WEIGHTED_MIX", [["X", 60], ["Y", 30]]), null);
if (bad.problem === "MIX_NOT_100" && bad.views.length === 0) ok++; else { fail++; console.log("FALHA mix 90%"); }
const blocks = stackBlocks(a && analyzeScenario(d5, null).views[0].elements, "op1", true);
if (blocks.map((x) => x.name).join(",") === "Montar rolamento,Pegar carcaça,Caminhar" && blocks[2].end === 25) ok++; else { fail++; console.log("FALHA blocos", blocks); }
console.log(`${ok} verificações ok, ${fail} falha(s).`);
if (fail) process.exit(1);

{

  const d = {
    modelMode: "SINGLE" as const,
    models: [{ model: "A", mixPercent: 100 }],
    operators: [{ id: "o1", label: "Op 1" }, { id: "o2", label: "Op 2" }],
    elements: [
      { id: "e1", operatorId: "o1", name: "Assemble", valueCategory: "VA" as const, activityType: "MANUAL" as const, times: { A: 30 } },
      { id: "e2", operatorId: "o1", name: "Walk", valueCategory: "NVA" as const, activityType: "WALK" as const, times: { A: 10 } },
      { id: "e3", operatorId: "o2", name: "Test", valueCategory: "VA" as const, activityType: "MANUAL" as const, times: { A: 10 } },
    ],
  };
  const r = recommend(d, 30);
  const mv = r.find((x) => x.id === "move");
  console.log(r.map((x) => x.title).join(" | "));
  if (!mv || mv.move?.elementId !== "e2" || Math.abs(mv.move.newCt - 30) > 1e-6) throw new Error("recommend move failed");
  if (!r.some((x) => x.id === "target")) throw new Error("target rec missing");
  console.log("recommend OK");
}
