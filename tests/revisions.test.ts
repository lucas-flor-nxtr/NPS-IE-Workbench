// Revisões do Yamazumi: nova revisão, agrupamento por linhagem e comparação antes × depois.
import { changeCounts, compareData, groupRevisions, lineageOf, makeCopy, makeRevision, movedFrom, movedTo, nextRevision, revisionSeries, siblings } from "../src/lib/yamazumi-revisions";
import { overviewRows, representative, sortRows } from "../src/lib/yamazumi-overview";
import type { YScenario } from "../src/lib/yamazumi-store";
import { NOTE_MAX, parseData, type YamazumiData } from "../src/lib/yamazumi-domain";

let ok = 0;
let fail = 0;
const is = (cond: boolean, msg: string) => {
  if (cond) ok++;
  else {
    fail++;
    console.log("FALHA", msg);
  }
};
const near = (a: number | null | undefined, b: number, msg: string) => is(a != null && Math.abs(a - b) < 0.05, `${msg} (${a} ≠ ${b})`);

const data = (): YamazumiData => ({
  modelMode: "SINGLE",
  models: [{ model: "M1", mixPercent: 100 }],
  operators: [
    { id: "o1", label: "Op 1" },
    { id: "o2", label: "Op 2" },
    { id: "o3", label: "Op 3" },
  ],
  elements: [
    { id: "a", operatorId: "o1", name: "Pegar", valueCategory: "NNVA", activityType: "MANUAL", times: { M1: 10 } },
    { id: "b", operatorId: "o1", name: "Montar", valueCategory: "VA", activityType: "MANUAL", times: { M1: 20 } },
    { id: "c", operatorId: "o2", name: "Parafusar", valueCategory: "VA", activityType: "MANUAL", times: { M1: 30 } },
    { id: "d", operatorId: "o2", name: "Andar", valueCategory: "NVA", activityType: "WALK", times: { M1: 10 } },
    { id: "e", operatorId: "o3", name: "Inspecionar", valueCategory: "NNVA", activityType: "MANUAL", times: { M1: 20 } },
  ],
});
const scenario = (over: Partial<YScenario>): YScenario => ({
  id: 1,
  key: "y-1",
  plant: "89/Porto Alegre",
  line: "L1",
  cell: "C1",
  name: "Cell C1",
  description: "",
  status: "aprovado",
  revision: 1,
  lineage: "y-1",
  targetCt: 40,
  data: data(),
  ctSeconds: 40,
  efficiency: null,
  modifiedBy: "x",
  modified: "t",
  ...over,
});

const r1 = scenario({});
const other = scenario({ id: 9, key: "y-9", name: "Outra célula", lineage: "y-9" });
const r2 = makeRevision(r1, [r1, other], "y-2", "Enzo");
is(r2.revision === 2 && r2.lineage === "y-1" && r2.status === "rascunho" && r2.key === "y-2" && r2.id === undefined, "nova revisão: Rev. 2, mesma linhagem, rascunho, sem id");
is(r2.data !== r1.data && JSON.stringify(r2.data) === JSON.stringify(r1.data), "nova revisão: cópia dos dados (ids mantidos)");
r2.data.elements[0].times.M1 = 99;
near(r1.data.elements[0].times.M1, 10, "alterar a revisão nova não muda a aprovada");
const r3 = makeRevision(r2, [r1, r2, other], "y-3", "Enzo");
is(r3.revision === 3 && r3.lineage === "y-1", "revisão da revisão continua a mesma linhagem");
is(nextRevision([r1, r2], r1) === 3, "próxima revisão considera todas da linhagem (partindo da Rev. 1)");
is(lineageOf(scenario({ lineage: "", key: "k" })) === "k", "sem linhagem usa a chave");
is(siblings([r1, r2, other], r1).map((x) => x.key).join() === "y-2", "irmãs: só a mesma linhagem, sem a própria");
const groups = groupRevisions([r1, other, r2, r3]);
is(groups.length === 2 && groups[0].map((x) => x.revision).join() === "3,2,1" && groups[1][0].key === "y-9", "agrupar por linhagem, revisão mais nova primeiro");
is(groups[0][0].name === "Cell C1" && groups[1][0].name === "Outra célula", "grupos em ordem de nome");

// ---- comparação ----
const same = compareData({ data: data(), targetCt: 40 }, { data: data(), targetCt: 40 });
is(same.same && same.changes.length === 0, "dados iguais: nada mudou");
const before = { data: data(), targetCt: 40 };
const nowData = data();
nowData.elements.find((e) => e.id === "d")!.operatorId = "o3"; // andar vai para o op 3
nowData.elements.find((e) => e.id === "c")!.times.M1 = 24; // parafusar 30 → 24
nowData.elements.find((e) => e.id === "a")!.name = "Pegar peça";
nowData.elements.find((e) => e.id === "e")!.valueCategory = "NVA";
nowData.elements.push({ id: "n", operatorId: "o1", name: "Novo", valueCategory: "VA", activityType: "MACHINE", machine: "Prensa", times: { M1: 5 } });
nowData.elements = nowData.elements.filter((e) => e.id !== "b"); // montar removido
const cmp = compareData(before, { data: nowData, targetCt: 40 });
const m = (id: string) => cmp.metrics.find((x) => x.id === id)!;
near(m("ct").before, 40, "CT antes (op 2: 30 + 10)");
near(m("ct").after, 30, "CT depois (op 3 com 20 + 10 = 30; op 2 com 24)");
near(m("ct").delta, -10, "delta do CT");
near(m("content").before, 90, "conteúdo antes");
near(m("content").after, 64, "conteúdo depois (10 + 24 + 10 + 20; Montar saiu e a máquina não conta)");
is(m("ct").better === "lower" && m("efficiency").better === "higher" && m("minOperators").better === null, "o que é melhor em cada métrica");
near(m("minOperators").before, 3, "operadores mínimos antes (90 ÷ 40)");
near(m("minOperators").after, 2, "operadores mínimos depois (64 ÷ 40)");
is(m("operators").before === 3 && m("operators").after === 3 && m("operators").delta === 0, "operadores iguais");
const opRow = (id: string) => cmp.operators.find((x) => x.id === id)!;
near(opRow("o1").before, 30, "ciclo do op 1 antes");
near(opRow("o1").after, 10, "ciclo do op 1 depois");
near(opRow("o3").after, 30, "ciclo do op 3 depois");
const ch = (id: string) => cmp.changes.find((x) => x.id === id)!;
is(ch("d").kind === "changed" && ch("d").changes.some((c) => c.field === "Operator" && c.from === "Op 2" && c.to === "Op 3"), "elemento movido de operador");
is(ch("c").changes.length === 1 && ch("c").changes[0].field === "Time" && ch("c").changes[0].from === "30.0 s" && ch("c").changes[0].to === "24.0 s" && ch("c").changes[0].model === undefined, "tempo alterado (um modelo: sem nome de modelo)");
is(ch("a").changes[0].field === "Name" && ch("a").changes[0].to === "Pegar peça", "nome alterado");
is(ch("e").changes[0].field === "Category" && ch("e").changes[0].from === "NNVA" && ch("e").changes[0].to === "NVA", "categoria alterada");
is(ch("n").kind === "added" && ch("n").operator === "Op 1" && ch("b").kind === "removed" && ch("b").operator === "Op 1", "elemento novo e removido");
is(!cmp.same && cmp.changes.length === 6, `6 mudanças (achou ${cmp.changes.length})`);

// quem mudou de operador
const from = movedFrom(cmp);
is(from.size === 1 && from.get("d") === "Op 2", "movedFrom: só o elemento que trocou de operador, com a origem");
const to = movedTo(cmp);
is(to.size === 1 && to.get("d") === "Op 3", "movedTo: o destino do elemento movido");
const cnt = changeCounts(cmp);
is(cnt.moved === 1 && cnt.retimed === 1 && cnt.edited === 2 && cnt.added === 1 && cnt.removed === 1 && cnt.total === 6, `contagem de mudanças (${JSON.stringify(cnt)})`);
// composição VA / NNVA / NVA (a máquina não entra)
near(cmp.mix.before.VA, 50, "composição antes: VA");
near(cmp.mix.before.NNVA, 30, "composição antes: NNVA");
near(cmp.mix.before.NVA, 10, "composição antes: NVA");
near(cmp.mix.after.VA, 24, "composição depois: VA (Montar saiu, Parafusar 24)");
near(cmp.mix.after.NNVA, 10, "composição depois: NNVA");
near(cmp.mix.after.NVA, 30, "composição depois: NVA (Andar 10 + Inspecionar agora NVA 20; a máquina nova fica de fora)");
is(changeCounts(same).total === 0 && changeCounts(same).moved === 0, "contagem sem mudanças = 0");
// série por revisão (a revisão aberta entra com os dados da tela)
const live = { ...r2, id: 2, data: nowData, status: "rascunho" as const };
const series = revisionSeries([r1, other, live], live);
is(series.length === 2 && series[0].revision === 1 && series[1].revision === 2 && !series[0].current && series[1].current, "série: Rev. 1 e Rev. 2 em ordem, a atual marcada");
near(series[0].ct, 40, "série: CT da Rev. 1");
near(series[1].ct, 30, "série: CT da revisão aberta usa os dados da tela");
is(series[0].status === "aprovado" && series[1].status === "rascunho", "série: status de cada revisão");
is(revisionSeries([r1], r1).length === 1 && revisionSeries([r1], r1)[0].current, "série: sem outras revisões só tem a atual");
// operador novo e alvo diferente
const withOp = data();
withOp.operators.push({ id: "o4", label: "Op 4" });
const cmpOp = compareData(before, { data: withOp, targetCt: 35 });
is(cmpOp.operators.length === 4 && cmpOp.operators[3].before === null && cmpOp.operators[3].after === 0, "operador novo só existe depois");
is(!cmpOp.same, "alvo diferente já conta como mudança");
// vários modelos: o nome do modelo aparece
const multi = (t: number): YamazumiData => ({ ...data(), modelMode: "OVERLAY", models: [{ model: "M1", mixPercent: 100 }, { model: "M2", mixPercent: 100 }], elements: [{ id: "a", operatorId: "o1", name: "A", valueCategory: "VA", activityType: "MANUAL", times: { M1: 5, M2: t } }] });
const cm = compareData({ data: multi(7), targetCt: null }, { data: multi(9), targetCt: null });
is(cm.changes.length === 1 && cm.changes[0].changes[0].model === "M2", "vários modelos: indica em qual o tempo mudou");
// dados inválidos (mix ≠ 100) não quebram
const bad = compareData({ data: { ...data(), modelMode: "WEIGHTED_MIX", models: [{ model: "M1", mixPercent: 50 }] }, targetCt: null }, before);
is(bad.metrics[0].before === null && bad.metrics[0].delta === null, "cenário com problema: métricas vazias, sem erro");

// ---- cópia como base ----
let n = 0;
const newId = () => `n${++n}`;
const base = scenario({ description: "Linha de teste", data: { ...data(), note: "motivo antigo" } });
const copy = makeCopy(base, "y-50", "Ana", { name: "Cópia", cell: "C2" }, newId);
is(copy.key === "y-50" && copy.lineage === "y-50" && copy.revision === 1 && copy.status === "rascunho" && copy.id === undefined, "cópia: chave e linhagem novas, Rev. 1, rascunho, sem id");
is(copy.name === "Cópia" && copy.cell === "C2" && copy.description === "Linha de teste" && copy.targetCt === 40, "cópia: nome/célula novos, descrição e alvo mantidos");
is(copy.data.note === undefined && base.data.note === "motivo antigo", "cópia: a nota da revisão não passa e o original fica como está");
is(copy.data.operators.length === 3 && copy.data.elements.length === 5, "cópia: mesmos operadores e elementos");
is(copy.data.operators.every((o) => !["o1", "o2", "o3"].includes(o.id)) && copy.data.elements.every((e) => !["a", "b", "c", "d", "e"].includes(e.id)), "cópia: ids novos");
const opMap = new Map(base.data.operators.map((o, i) => [o.id, copy.data.operators[i].id]));
is(base.data.elements.every((e, i) => copy.data.elements[i].operatorId === opMap.get(e.operatorId) && copy.data.elements[i].times.M1 === e.times.M1 && copy.data.elements[i].name === e.name), "cópia: cada elemento continua no operador equivalente, com os mesmos tempos");
copy.data.elements[0].times.M1 = 77;
near(base.data.elements[0].times.M1, 10, "cópia: alterar a cópia não muda o original");
const cmpCopy = compareData({ data: base.data, targetCt: 40 }, { data: makeCopy(base, "y-51", "Ana", { name: "x", cell: "C1" }, newId).data, targetCt: 40 });
is(cmpCopy.metrics.every((m) => m.delta === 0 || m.delta === null), "cópia: mesmas métricas do original");
// ---- nota da revisão ----
const noted = scenario({ data: { ...data(), note: "mover o Walk" } });
is(makeRevision(noted, [noted], "y-60", "Enzo").data.note === undefined, "nova revisão começa sem nota");
is(parseData(JSON.stringify({ ...data(), note: "  mover o Walk  " })).note === "mover o Walk", "parseData mantém a nota (sem espaços nas pontas)");
is(parseData(JSON.stringify({ ...data(), note: "   " })).note === undefined && parseData(JSON.stringify(data())).note === undefined, "parseData: nota vazia some");
is((parseData(JSON.stringify({ ...data(), note: "x".repeat(1000) })).note ?? "").length === NOTE_MAX, "parseData limita o tamanho da nota");
// ---- visão da planta ----
const aprov = scenario({ key: "a1", lineage: "a1", name: "Cenário A", status: "aprovado", revision: 1, targetCt: 35 });
const aprovRev2 = scenario({ key: "a2", lineage: "a1", name: "Cenário A", status: "rascunho", revision: 2, targetCt: 35 });
const soRascunho = scenario({ key: "b1", lineage: "b1", name: "Cenário B", cell: "C2", line: "L9", status: "rascunho", revision: 1, targetCt: null });
const obs = scenario({ key: "c1", lineage: "c1", name: "Cenário C", status: "obsoleto", revision: 1 });
const obs2 = scenario({ key: "c2", lineage: "c1", name: "Cenário C", status: "revisao", revision: 2 });
is(representative([aprov, aprovRev2]).key === "a1", "representante: a aprovada, mesmo que exista revisão mais nova em rascunho");
is(representative([obs, obs2]).key === "c2" && representative([obs]).key === "c1", "representante: sem aprovada, a mais nova que não é obsoleta; só obsoleta, ela mesma");
const rows = overviewRows([aprov, aprovRev2, soRascunho, obs, obs2]);
is(rows.length === 3, `uma linha por trabalho (${rows.length})`);
const rowA = rows.find((r) => r.s.key === "a1")!;
near(rowA.ct, 40, "visão: CT do trabalho");
near(rowA.gap, 5, "visão: distância do alvo (40 − 35)");
is(rowA.operators === 3, "visão: conta operadores");
near(rowA.minOperators, 3, "visão: operadores mínimos (90 ÷ 35 → 3)");
const rowB = rows.find((r) => r.s.key === "b1")!;
is(rowB.gap === null, "visão: sem alvo não há distância");
is(sortRows(rows, "gap")[0].s.key === "a1" && sortRows(rows, "gap").at(-1)!.gap === null, "ordenar por distância: maior primeiro, sem alvo por último");
const byCell = sortRows(rows, "cell").map((r) => r.s.cell);
is([...byCell].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join() === byCell.join(), "ordenar por célula: ordem alfabética");

console.log(`${ok} ok, ${fail} falha(s).`);
if (fail) process.exit(1);
