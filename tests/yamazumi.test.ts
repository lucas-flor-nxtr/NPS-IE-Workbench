import { recommend, analyzeScenario, moveElement, stackBlocks, type YamazumiData, type ValueCategory, type ActivityType } from "../src/lib/yamazumi-domain";
import { importElements } from "../src/lib/yamazumi-import";
import { machineBalance, machineOccupancy, wctForOperator, wctLosses, wrapSegments } from "../src/lib/yamazumi-wct";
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
// ---- WCT: Op 1 = pegar 4 (manual), montar 18 (manual), prensar 12 (máquina, começa após montar), andar 3 ----
const wv = analyzeScenario(d5, 60).views[0];
const w1 = wctForOperator(wv.elements, d5.operators, "op1", 60);
near(w1.cycle, 25, "WCT ciclo do operador 1 (máquina não conta)");
near(w1.machine, 12, "WCT tempo de máquina");
near(w1.rows[2].start, 22, "WCT máquina começa quando a montagem termina");
near(w1.rows[2].end, 34, "WCT máquina termina");
near(w1.rows[3].start, 22, "WCT andar começa junto da máquina (operador segue)");
near(w1.takt, 60, "WCT takt = CT alvo");
if (!w1.overTakt) ok++; else { fail++; console.log("FALHA WCT overTakt"); }
const w5 = wctForOperator(wv.elements, d5.operators, "op4", null);
near(w5.takt, 51, "WCT sem alvo: takt = maior ciclo");
const wrapped = wrapSegments(50, 70, 60);
if (wrapped.length === 2 && wrapped[0].to === 60 && wrapped[1].from === 0 && wrapped[1].to === 10) ok++; else { fail++; console.log("FALHA WCT dar a volta", wrapped); }
const wOver = wctForOperator(wv.elements, d5.operators, "op5", 30);
if (wOver.overTakt) ok++; else { fail++; console.log("FALHA WCT ciclo acima do takt"); }
const mbEls = wv.elements.map((e) => (e.id === "e1" ? { ...e, machine: "Bench A" } : e.id === "e2" ? { ...e, machine: "Bench A" } : e.id === "e3" ? { ...e, machine: "Press 1" } : e));
const mb = machineBalance(mbEls, d5.operators);
near(mb.rows[0].byMachine["Bench A"], 22, "balanço: tempo do op1 na bancada");
near(mb.rows[0].byMachine[""], 3, "balanço: elemento sem máquina");
near(mb.rows[0].total, 25, "balanço: total do op1 (máquina não entra)");
if (!("Press 1" in mb.rows[0].byMachine) && mb.machines.includes("Bench A") && mb.machines.includes("")) ok++; else { fail++; console.log("FALHA balanço máquinas", mb); }
near(mb.max, 51, "balanço: maior operador");
// ---- WCT: ocupação das máquinas e perdas (caminhada + espera) ----
const occ = machineOccupancy(mbEls, 60);
if (occ.length === 2 && occ[0].machine === "" && occ[1].machine === "Press 1") ok++; else { fail++; console.log("FALHA ocupação: máquinas", occ); }
near(occ[0].seconds, 20, "ocupação: máquina sem nome (teste do op4)");
near(occ[1].seconds, 12, "ocupação: prensa 1");
near(occ[1].share, 0.2, "ocupação: 12 s de 60 s");
near(occ[1].idle, 48, "ocupação: folga da prensa");
const occOver = machineOccupancy(mbEls, 10);
if ((occOver[0].share ?? 0) > 1 && (occOver[0].idle ?? 0) < 0) ok++; else { fail++; console.log("FALHA ocupação acima do takt", occOver); }
if (machineOccupancy(mbEls, 0).every((r) => r.share === null && r.idle === null)) ok++; else { fail++; console.log("FALHA ocupação sem takt"); }
const loss = wctLosses(d5.operators.map((o) => wctForOperator(wv.elements, d5.operators, o.id, 60)));
near(loss.walk, 9, "perdas: caminhada (3 + 6)");
near(loss.wait, 5, "perdas: espera");
near(loss.total, 14, "perdas: caminhada + espera");
near(loss.cycles, 183, "perdas: soma dos ciclos (máquina não entra)");
near((loss.share ?? 0) * 100, (14 / 183) * 100, "perdas: % dos ciclos");
// ---- Importação de CSV ----
const base = make(2, [[1, "Existente", "VA", "MANUAL", M(5)]], "SINGLE", [["100", 100]]);
const imp = importElements("Operador;Elemento;Tipo;Categoria;Máquina / Estação;Tempo (s)\nOp 1;Pegar peça;Manual;NNVA;Bancada A;4,5\nOp 3;Prensar;Máquina;VA;Prensa 1;12\nOp 2;;Manual;VA;;3\nOp 2;Andar;Caminhada;NVA;;2\n", base);
if (!imp.error && imp.elements.length === 3) ok++; else { fail++; console.log("FALHA import linhas", imp); }
near(imp.elements[0].times["100"], 4.5, "import: vírgula decimal");
if (imp.elements[1].activityType === "MACHINE" && imp.elements[1].machine === "Prensa 1") ok++; else { fail++; console.log("FALHA import máquina"); }
if (imp.operators.length === 1 && imp.operators[0].label === "Op 3" && imp.elements[1].operatorId === imp.operators[0].id) ok++; else { fail++; console.log("FALHA import operador novo"); }
if (imp.elements[0].operatorId === "op1" && imp.elements[2].operatorId === "op2" && imp.elements[2].valueCategory === "NVA" && imp.elements[2].activityType === "WALK") ok++; else { fail++; console.log("FALHA import operador existente"); }
const impModel = importElements("Element,100,200\n\"Pegar, limpar\",3,4\n", make(1, [], "OVERLAY", [["100", 100], ["200", 100]]));
if (impModel.elements[0]?.name === "Pegar, limpar" && impModel.elements[0].times["200"] === 4) ok++; else { fail++; console.log("FALHA import por modelo", impModel); }
if (importElements("Operator;Time\nOp 1;3\n", base).error === "NO_NAME_COLUMN" && importElements("Element\nA\n", base).error === "NO_TIME_COLUMN") ok++; else { fail++; console.log("FALHA import erros"); }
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
