// Testes do fluxograma da planta (Master data): grafo a partir dos estudos, posições e pré-preenchimento dos estudos.
import type { MachineDef, ModelDef, Scenario } from "../src/lib/buffer-engine";
import type { DictItem } from "../src/lib/dictionary";
import { diffLinks, linkToFields, rowToLink, type StoredLink } from "../src/lib/plant-links";
import { addLink, buildTree, layoutTree, linkProblem, ancestorsOf, parseLinks, pickIdsOf, presetExpanded, removeLink, visibleEdges, visibleOf } from "../src/lib/plant-tree";
import { CELL_W, buildPlantFlow, layoutCells, layoutMachines, machinesOfCell, machinesOfUnits, parseWipSeed, rankNodes, wipSeed, yamazumiPrefill, type StudyFlow } from "../src/lib/plant-flow-graph";

let failures = 0;
let passes = 0;
function is(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures++;
    console.log(`FALHOU  ${name}: obtido ${JSON.stringify(got)}, esperado ${JSON.stringify(want)}`);
  } else {
    passes++;
    console.log(`ok      ${name}: ${JSON.stringify(got)}`);
  }
}

const model = (id: string, extra: Partial<ModelDef> = {}): ModelDef => ({ id, name: id, active: true, kind: "continuo", campaign: 0, demandPerDay: 300, ...extra });
const machine = (id: string, ct: Record<string, number>, extra: Partial<MachineDef> = {}): MachineDef => ({ id, name: id, oee: 0.8, setupMin: 5, lotsPerCycle: 1, ct, setupOverrides: {}, ...extra });
function scenario(models: ModelDef[], machines: MachineDef[], routes: Record<string, string[]>): Scenario {
  const n = Math.max(...Object.values(routes).map((r) => r.length));
  return {
    name: "S",
    stages: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `E${i}` })),
    buffers: [],
    models,
    machines,
    routes,
    multiples: {},
    premise: "planilha",
    hoursPerDay: 10,
    maxUtil: 0.85,
  };
}
const dictItem = (id: number, kind: DictItem["kind"], name: string, parent = "", extra: Partial<DictItem> = {}): DictItem => ({ id, plant: "89", kind, name, parent, active: true, oee: null, changeoverMin: null, createdBy: "", ...extra });

const study: StudyFlow = {
  key: "d-1",
  name: "Estudo 1",
  status: "aprovado",
  cell: "C1, C2",
  sc: scenario(
    [model("X"), model("Y", { kind: "campanha", campaign: 500, demandPerDay: 120 })],
    [machine("M1", { X: 30, Y: 40 }), machine("M2", { X: 20 }), machine("M3", { Y: 25 })],
    { X: ["M1", "M2"], Y: ["M1", "M3"] },
  ),
};
const dict: DictItem[] = [
  dictItem(1, "linha", "L1"),
  dictItem(2, "celula", "C1", "L1"),
  dictItem(3, "celula", "C2", "L1"),
  dictItem(4, "celula", "C3", "L1"),
  dictItem(5, "maquina", "M1", "C1", { oee: 0.9, changeoverMin: 10 }),
  dictItem(6, "maquina", "M2", "C2"),
  dictItem(7, "maquina", "M3", "C2"),
  dictItem(8, "maquina", "M4", "C3", { oee: 0.7 }),
  dictItem(9, "maquina", "Velha", "C3", { active: false }),
];

{
  console.log("\n1. Grafo a partir de um estudo");
  const f = buildPlantFlow([study], dict);
  is("ligações entre máquinas", f.machineEdges.map((e) => `${e.from}>${e.to}:${e.families.join("+")}`).sort(), ["m1>m2:X", "m1>m3:Y"]);
  is("ligação entre células soma as famílias", f.cellEdges.map((e) => `${e.from}>${e.to}:${e.families.join("+")}`), ["c1>c2:X+Y"]);
  is("máquina inativa fica de fora", f.machines.map((m) => m.name), ["M1", "M2", "M3", "M4"]);
  is("célula de cada máquina vem do cadastro", f.machines.map((m) => `${m.name}:${m.cell}`), ["M1:c1", "M2:c2", "M3:c2", "M4:c3"]);
  is("OEE e troca: cadastro vale mais que o estudo", [f.machines[0].oee, f.machines[0].changeoverMin], [0.9, 10]);
  is("sem dado no cadastro, usa o do estudo", [f.machines[1].oee, f.machines[1].changeoverMin], [0.8, 5]);
  is("máquina só no cadastro (M4): sem estudo", [f.machines[3].studies.length, f.machines[3].families.length, f.machines[3].oee], [0, 0, 0.7]);
  is("famílias da planta", f.families, ["X", "Y"]);
  is("linha da célula", f.cells.find((c) => c.id === "c1")!.line, "L1");
  is("tempos de ciclo por família", f.machines[0].def!.ct, { X: 30, Y: 40 });
  is("estudo obsoleto é ignorado", buildPlantFlow([{ ...study, status: "obsoleto" }], dict).machineEdges.length, 0);
  const withLinkFam = buildPlantFlow([study], dict, [{ from: "C:c1", to: "C:c2", families: ["Z", "X"] }]);
  is("família que só aparece numa ligação (sem estudo) também entra na lista, sem repetir", withLinkFam.families, ["X", "Y", "Z"]);
}

{
  console.log("\n2. Máquina de estudo que não está nos cadastros");
  const s2: StudyFlow = { ...study, key: "d-2", name: "Estudo 2", cell: "C9", sc: scenario([model("X")], [machine("Z1", { X: 10 }), machine("Z2", { X: 12 })], { X: ["Z1", "Z2"] }) };
  const f = buildPlantFlow([s2], []);
  is("usa a célula única do estudo", f.machines.map((m) => `${m.name}:${m.cell}:${m.inDictionary}`), ["Z1:c9:false", "Z2:c9:false"]);
  is("célula nova aparece", f.cells.map((c) => c.name), ["C9"]);
  is("sem ligação entre células (mesma célula)", f.cellEdges.length, 0);
  const multi = buildPlantFlow([{ ...s2, cell: "A, B" }], []);
  is("estudo com várias células e máquina sem cadastro: sem célula", multi.machines.every((m) => m.cell === ""), true);
}

{
  console.log("\n3. Posições");
  const f = buildPlantFlow([study], dict);
  const lc = layoutCells(f);
  const c1 = lc.boxes.get("c1")!;
  const c2 = lc.boxes.get("c2")!;
  const c3 = lc.boxes.get("c3")!;
  is("C2 depois de C1", c2.x > c1.x, true);
  is("célula sem fluxo vai para a última coluna", [lc.isolated.has("c3"), c3.x >= c2.x + CELL_W], [true, true]);
  const lm = layoutMachines(f);
  const m1 = lm.boxes.get("m1")!;
  const m2 = lm.boxes.get("m2")!;
  const m3 = lm.boxes.get("m3")!;
  is("M1 antes de M2 e M3", m1.x < m2.x && m1.x < m3.x, true);
  is("M2 e M3 na mesma célula não se sobrepõem", m2.x === m3.x && Math.abs(m2.y - m3.y) >= m2.h, true);
  is("quadro de C2 contém M2 e M3", [m2, m3].every((b) => { const fr = lm.frames.get("c2")!; return b.x >= fr.x && b.x + b.w <= fr.x + fr.w && b.y >= fr.y && b.y + b.h <= fr.y + fr.h; }), true);
  const r = rankNodes(["a", "b", "c"], [["a", "b"], ["b", "c"], ["c", "a"]]);
  is("retrabalho (ciclo) não trava e mantém ordem", [r.get("a"), r.get("b"), r.get("c")], [0, 1, 2]);
  is("ramificação usa o maior caminho", [...rankNodes(["a", "b", "c"], [["a", "b"], ["b", "c"], ["a", "c"]])].map(([k, v]) => `${k}${v}`), ["a0", "b1", "c2"]);
}

{
  console.log("\n4. Estudo do WIP Buffer pré-preenchido");
  const f = buildPlantFlow([study], dict);
  is("célula inteira vira as máquinas dela (para o Yamazumi), na ordem", machinesOfUnits(f, [f.cellUnits.c2.id, "m1"]), ["m1", "m2", "m3"]);
  is("máquinas de uma célula", machinesOfCell(f, "c2"), ["m2", "m3"]);
  const cs = wipSeed(f, [f.cellUnits.c2.id, f.cellUnits.c1.id]);
  is("células como etapas, na ordem do fluxo entre células", cs.stages.map((s) => s.name), ["C1", "C2"]);
  is("célula sem estudo própria herda as famílias da célula", cs.models.map((m) => m.name), ["X", "Y"]);
  is("rotas só com células", cs.routes, { "f-1": ["m-1", "m-2"], "f-2": ["m-1", "m-2"] });
  is("célula sem estudo: tempos em branco para preencher", cs.machines.map((m) => JSON.stringify(m.ct)), ["{}", "{}"]);
  is("Yamazumi a partir de uma célula usa as máquinas dela", yamazumiPrefill(f, [f.cellUnits.c2.id], () => "i" + Math.random(), "C2").data.elements.map((e) => e.machine), ["M2", "M3"]);
  const seed = wipSeed(f, ["m3", "m1", "m2"]);
  is("etapas: uma por coluna do fluxo", seed.stages.map((s) => s.name), ["M1", "M2 / M3"]);
  is("famílias com demanda e tipo copiados", seed.models.map((m) => `${m.name}:${m.kind}:${m.demandPerDay}`), ["X:continuo:300", "Y:campanha:120"]);
  is("rotas por família", seed.routes, { "f-1": ["m-1", "m-2"], "f-2": ["m-1", "m-3"] });
  is("máquina com OEE, troca e CT por família", [seed.machines[0].oee, seed.machines[0].setupMin, seed.machines[0].ct], [0.9, 10, { "f-1": 30, "f-2": 40 }]);
  is("buffer entre as etapas", seed.buffers.map((b) => b.code), ["A"]);
  is("múltiplos sem valor", seed.multiples, { "f-1": [null], "f-2": [null] });
  const parsed = parseWipSeed({ seed: JSON.parse(JSON.stringify(seed)) });
  is("validação aceita o que o fluxograma gera", [parsed?.stages.length, parsed?.models.length, parsed?.machines.length], [2, 2, 3]);
  is("validação mantém as rotas", parsed?.routes, seed.routes);
  is("validação recusa lixo", [parseWipSeed(null), parseWipSeed({ seed: { stages: "x" } }), parseWipSeed({ seed: { stages: [], models: [], machines: [], routes: {}, multiples: {} } })], [null, null, null]);
  const bad = parseWipSeed({ seed: { stages: [{ id: "s", name: "S" }], models: [{ id: "f", name: "F", demandPerDay: "x" }], machines: [{ id: "m", name: "M", oee: 5, setupMin: -3, ct: { f: -1 } }], routes: { f: ["inexistente"] }, multiples: {} } });
  is("valores fora da faixa são corrigidos", [bad?.machines[0].oee, bad?.machines[0].setupMin, bad?.machines[0].ct, bad?.routes.f, bad?.models[0].demandPerDay], [1, 0, { f: null }, [null], null]);
}

{
  console.log("\n5. Cenário do Yamazumi pré-preenchido");
  const f = buildPlantFlow([study], dict);
  let n = 0;
  const p = yamazumiPrefill(f, ["m1", "m2", "m3"], () => `id${++n}`, "C2");
  is("modo e famílias", [p.data.modelMode, p.data.models.map((m) => `${m.model}:${m.mixPercent}`)], ["OVERLAY", ["X:100", "Y:0"]]);
  is("um elemento de máquina por máquina, com a máquina e o CT", p.data.elements.map((e) => `${e.machine}:${e.activityType}:${JSON.stringify(e.times)}`), ['M1:MACHINE:{"X":30,"Y":40}', 'M2:MACHINE:{"X":20}', 'M3:MACHINE:{"Y":25}']);
  is("operadores", p.data.operators.map((o) => o.label), ["Op 1", "Op 2", "Op 3"]);
  is("elementos distribuídos pelos operadores", p.data.elements.map((e) => p.data.operators.findIndex((o) => o.id === e.operatorId)), [0, 1, 2]);
  const one = yamazumiPrefill(f, ["m2"], () => "x" + Math.random(), "C2");
  is("uma família só: modo único", one.data.modelMode, "SINGLE");
}

{
  console.log("\n6. Célula usada como etapa do estudo (em vez de máquina)");
  const s3: StudyFlow = {
    key: "d-3",
    name: "Estudo 3",
    status: "rascunho",
    cell: "Jaqueta, Rake 281, Montagem final",
    sc: scenario([model("X")], [machine("Jaqueta", { X: 30 }), machine("Rake 281", { X: 20 }), machine("Montagem final", { X: 12 }), machine("Prensa", { X: 5 })], { X: ["Jaqueta", "Rake 281", "Montagem final", "Prensa"] }),
  };
  const d3: DictItem[] = [
    dictItem(1, "linha", "L1"),
    dictItem(2, "celula", "Jaqueta", "L1"),
    dictItem(3, "celula", "Rake 281", "L1"),
    dictItem(4, "maquina", "Jaqueta", "Jaqueta"), // cadastrada como máquina por engano em um estudo antigo
    dictItem(5, "maquina", "Prensa", "Rake 281", { oee: 0.9 }),
  ];
  const f = buildPlantFlow([s3], d3);
  is("três unidades são células inteiras; Prensa continua máquina", f.machines.map((m) => `${m.name}:${m.isCell}`), ["Jaqueta:true", "Montagem final:true", "Prensa:false", "Rake 281:true"]);
  is("máquina cadastrada com nome de célula some (não vira máquina duplicada)", f.machines.filter((m) => m.name === "Jaqueta").length, 1);
  is("célula do estudo que não está nos Cadastros aparece", f.cells.map((c) => `${c.name}:${c.inDictionary}`), ["Jaqueta:true", "Montagem final:false", "Rake 281:true"]);
  is("ligações entre células (Prensa fica na Rake 281, então Montagem final → Rake 281 é um retorno)", f.cellEdges.map((e) => `${e.from}>${e.to}`).sort(), ["jaqueta>rake 281", "montagem final>rake 281", "rake 281>montagem final"]);
  is("célula guarda a unidade e as máquinas de verdade", [f.cells.find((c) => c.id === "rake 281")!.unit, f.cells.find((c) => c.id === "rake 281")!.machines], ["cell:rake 281", ["prensa"]]);
  const ids = [f.cellUnits.jaqueta.id, f.cellUnits["rake 281"].id, f.cellUnits["montagem final"].id];
  const seed = wipSeed(f, ids);
  is("etapas = células, na ordem", seed.stages.map((s) => s.name), ["Jaqueta", "Rake 281", "Montagem final"]);
  is("tempo de ciclo da célula copiado do estudo", seed.machines.map((m) => JSON.stringify(m.ct)), ['{"f-1":30}', '{"f-1":20}', '{"f-1":12}']);
  is("mistura de célula e máquina no mesmo estudo", wipSeed(f, [f.cellUnits.jaqueta.id, "prensa"]).stages.map((s) => s.name), ["Jaqueta", "Prensa"]);
  const lay = layoutMachines(f);
  is("célula usada como etapa tem caixa dentro do quadro da própria célula", [lay.boxes.has("cell:jaqueta"), lay.frames.has("jaqueta")], [true, true]);
}
{
  console.log("\n7. Célula > máquina, recolher e abrir, ligações à mão com famílias");
  const f = buildPlantFlow([study], dict);
  const tree = buildTree(f);
  is("as células são a raiz (a linha é só etiqueta)", tree.roots, ["C:c1", "C:c2", "C:c3"]);
  is("a linha vira etiqueta da célula", f.cells.map((c) => c.line), ["L1", "L1", "L1"]);
  is("máquinas dentro da célula", [tree.nodes.get("C:c2")!.children, tree.nodes.get("C:c1")!.children], [["M:m2", "M:m3"], ["M:m1"]]);
  is("ancestrais de uma máquina", ancestorsOf(tree, "M:m2"), ["C:c2"]);
  const cells = presetExpanded(tree, "cells");
  const machs = presetExpanded(tree, "machines");
  is("níveis: células recolhidas / abertas até as máquinas", [[...cells], [...machs].sort()], [[], ["C:c1", "C:c2", "C:c3"]]);
  is("o que se vê no lugar de uma máquina", [visibleOf(tree, cells, "M:m2"), visibleOf(tree, machs, "M:m2")], ["C:c2", "M:m2"]);
  is("setas no nível das máquinas", visibleEdges(f, tree, machs).map((e) => `${e.from}>${e.to}:${e.families.join("+")}`).sort(), ["M:m1>M:m2:X", "M:m1>M:m3:Y"]);
  is("setas no nível das células somam as famílias", visibleEdges(f, tree, cells).map((e) => `${e.from}>${e.to}:${e.families.join("+")}`), ["C:c1>C:c2:X+Y"]);
  is("sem as ligações dos estudos", visibleEdges(f, tree, cells, { studies: false }).length, 0);

  is("ligação inválida: nós iguais, um dentro do outro, inexistente", [linkProblem(tree, "C:c1", "C:c1"), linkProblem(tree, "M:m1", "C:c1"), linkProblem(tree, "C:c1", "C:zzz"), linkProblem(tree, "C:c3", "C:c1")], ["same", "nested", "missing", null]);
  const links = addLink([], "C:c3", "C:c1");
  is("a mesma ligação não duplica", addLink(links, "C:c3", "C:c1").length, 1);
  is("tirar uma ligação", removeLink(links, "C:c3", "C:c1"), []);
  is("ligação com famílias; juntar famílias do mesmo par", [addLink([], "C:a", "C:b", ["X"])[0].families, addLink(addLink([], "C:a", "C:b", ["X"]), "C:a", "C:b", ["Y"])[0].families, addLink(addLink([], "C:a", "C:b", ["X"]), "C:a", "C:b")[0].families], [["X"], ["X", "Y"], undefined]);
  is("lê ligações guardadas (com famílias) e ignora lixo", parseLinks(JSON.stringify([{ from: "C:a", to: "C:b", families: ["X", 5] }, { from: "x", to: "C:b" }, { from: "C:a", to: "C:a" }, { from: "C:a", to: "C:b" }, { from: "L:l", to: "C:b" }, 5, null])), [{ from: "C:a", to: "C:b", families: ["X"] }]);
  is("texto inválido vira lista vazia", [parseLinks("{"), parseLinks(null), parseLinks('{"a":1}')], [[], [], []]);

  const withLink = buildPlantFlow([study], dict, links);
  const edgesM = visibleEdges(withLink, buildTree(withLink), cells);
  is("ligação feita à mão sem famílias: marcada como geral", edgesM.map((e) => `${e.from}>${e.to}:${e.manual.length}:${e.families.length}:${e.plainManual}`).sort(), ["C:c1>C:c2:0:2:false", "C:c3>C:c1:1:0:true"]);
  const famLink = buildPlantFlow([study], dict, [{ from: "C:c1", to: "C:c3", families: ["Y"] }]);
  is("ligação feita à mão com famílias aparece nas cores delas", visibleEdges(famLink, buildTree(famLink), cells).filter((e) => e.manual.length).map((e) => `${e.from}>${e.to}:${e.families.join("+")}:${e.plainManual}`), ["C:c1>C:c3:Y:false"]);

  const lay = layoutTree(tree, cells, visibleEdges(f, tree, cells));
  const b = (id: string) => lay.boxes.get(id)!;
  is("nível células: nenhuma célula é quadro", lay.frames.size, 0);
  is("C2 depois de C1; C3 sem ligação fica solta", [b("C:c2").x > b("C:c1").x, [...lay.loose]], [true, ["C:c3"]]);
  const overlap = (p: string, q: string) => b(p).x < b(q).x + b(q).w && q !== p && b(q).x < b(p).x + b(p).w && b(p).y < b(q).y + b(q).h && b(q).y < b(p).y + b(p).h;
  is("nenhuma célula se sobrepõe", [overlap("C:c1", "C:c2"), overlap("C:c1", "C:c3"), overlap("C:c2", "C:c3")], [false, false, false]);
  const layM = layoutTree(tree, machs, visibleEdges(f, tree, machs));
  const mb = (id: string) => layM.boxes.get(id)!;
  is("nível máquinas: um quadro por célula", [...layM.frames].sort(), ["C:c1", "C:c2", "C:c3"]);
  is("M2 dentro do quadro da C2 e depois da M1", [mb("M:m2").x >= mb("C:c2").x && mb("M:m2").x + mb("M:m2").w <= mb("C:c2").x + mb("C:c2").w, mb("M:m2").x > mb("M:m1").x], [true, true]);
  const layLink = layoutTree(buildTree(withLink), cells, edgesM);
  is("depois de ligar C3 → C1, C3 deixa de ser solta e vem antes", [layLink.loose.size, layLink.boxes.get("C:c3")!.x < layLink.boxes.get("C:c1")!.x], [0, true]);

  is("marcar célula recolhida = a célula como unidade; aberta = as máquinas", [pickIdsOf(f, tree, cells, "C:c2"), pickIdsOf(f, tree, machs, "C:c2")], [["cell:c2"], ["m2", "m3"]]);
  is("marcar máquina", pickIdsOf(f, tree, machs, "M:m1"), ["m1"]);
  is("a ordem desenhada à mão vale na hora de levar ao estudo", wipSeed(withLink, [withLink.cellUnits.c1.id, withLink.cellUnits.c3.id]).stages.map((s) => s.name), ["C3", "C1"]);

  // compartilhada x dedicada: uma célula que manda para duas dedicadas, cada uma de uma família
  const sh: StudyFlow = {
    key: "d-9", name: "Estudo 9", status: "aprovado", cell: "Comp, DedX, DedY",
    sc: scenario([model("X"), model("Y")], [machine("Comp", { X: 10, Y: 12 }), machine("DedX", { X: 20 }), machine("DedY", { Y: 22 })], { X: ["Comp", "DedX"], Y: ["Comp", "DedY"] }),
  };
  const fs = buildPlantFlow([sh], []);
  is("compartilhada passa 2 famílias; dedicadas passam 1", fs.cells.map((c) => `${c.name}:${c.families.join("+")}`), ["Comp:X+Y", "DedX:X", "DedY:Y"]);
  is("setas da compartilhada para cada dedicada levam só a família certa", fs.cellEdges.map((e) => `${e.from}>${e.to}:${e.families.join("+")}`).sort(), ["comp>dedx:X", "comp>dedy:Y"]);
}
// ---- ligações compartilhadas (tabela FluxoPlanta) ----
{
  const stored: StoredLink[] = [
    { id: 1, link: { from: "C:a", to: "C:b" } },
    { id: 2, link: { from: "C:b", to: "C:c", families: ["X"] } },
    { id: 3, link: { from: "C:b", to: "C:c", families: ["X"] } }, // repetida do mesmo par
    { id: 4, link: { from: "M:m1", to: "M:m2" } },
  ];
  const next = [
    { from: "C:a", to: "C:b" }, // igual
    { from: "C:b", to: "C:c", families: ["X", "Y"] }, // famílias mudaram
    { from: "C:c", to: "C:d" }, // nova
  ];
  const d = diffLinks(stored, next);
  is("diff: cria só a ligação nova", d.add, [{ from: "C:c", to: "C:d" }]);
  is("diff: atualiza o par cujas famílias mudaram", d.update, [{ id: 2, link: { from: "C:b", to: "C:c", families: ["X", "Y"] } }]);
  is("diff: apaga a que saiu e a linha repetida", d.remove.sort(), [3, 4]);
  is("diff: sem mudança não faz nada", diffLinks(stored.slice(0, 1), [{ from: "C:a", to: "C:b" }]), { add: [], update: [], remove: [] });
  is("diff: famílias na mesma lista em outra ordem não contam como mudança", diffLinks([{ id: 9, link: { from: "C:a", to: "C:b", families: ["X", "Y"] } }], [{ from: "C:a", to: "C:b", families: ["Y", "X"] }]).update, []);
  const f = linkToFields("89", { from: "C:a", to: "M:b", families: ["X", "Y"] }, "Ana");
  is("campos da linha da tabela", f, { Title: "C:a > M:b", Planta: "89", De: "C:a", Para: "M:b", Familias: '["X","Y"]', CriadoPorNome: "Ana" });
  is("ligação sem famílias grava Familias vazio", linkToFields("89", { from: "C:a", to: "C:b" }, "Ana").Familias, "");
  is("linha da tabela volta a ser ligação", rowToLink(f), { from: "C:a", to: "M:b", families: ["X", "Y"] });
  is("linha sem famílias = todas", rowToLink({ De: "C:a", Para: "C:b", Familias: "" }), { from: "C:a", to: "C:b" });
  is("linha com famílias ilegíveis não derruba", rowToLink({ De: "C:a", Para: "C:b", Familias: "{ruim" }), { from: "C:a", to: "C:b" });
  is("linha inválida (origem igual ao destino, ou sem C:/M:) é ignorada", [rowToLink({ De: "C:a", Para: "C:a" }), rowToLink({ De: "x", Para: "C:b" }), rowToLink({})], [null, null, null]);
}
console.log(`\n${passes} ok, ${failures} falhas`);
if (failures) process.exitCode = 1;
