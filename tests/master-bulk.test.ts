// Testes da carga em massa do Master data por Excel: modelo, leitura da planilha e plano (criar / completar / ignorar / erro).
import type { DictItem } from "../src/lib/dictionary";
import { buildTemplate, BULK_HEADERS, countBy, countFlow, oeeFraction, parseBulkSheets, parseFlowSheet, parseMasterSheet, planBulk, planFlow, templateDataFrom, toImportRows, type BulkRow } from "../src/lib/master-bulk";
import type { PlantLink } from "../src/lib/plant-flow-graph";
import { readWorkbook, type XCell, type XSheet } from "../src/lib/xlsx-read";
import { partText, readZipParts } from "../src/lib/zip-write";

let ok = 0;
let fail = 0;
function is(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail++;
    console.log(`FALHOU  ${name}: obtido ${JSON.stringify(got)}, esperado ${JSON.stringify(want)}`);
  } else {
    ok++;
    console.log(`ok      ${name}`);
  }
}

/** planilha a partir de uma matriz de linhas (null = vazio) */
function sheetOf(table: (string | number | null)[][]): XSheet {
  const rows = new Map<number, Map<number, XCell>>();
  table.forEach((r, i) => {
    const m = new Map<number, XCell>();
    r.forEach((v, j) => {
      if (v !== null) m.set(j + 1, { value: v, formula: false });
    });
    rows.set(i + 1, m);
  });
  return { name: "S", rows, maxRow: table.length };
}
const item = (kind: DictItem["kind"], name: string, extra: Partial<DictItem> = {}): DictItem => ({ id: Math.floor(Math.random() * 1e6), plant: "89", kind, name, parent: "", active: true, oee: null, changeoverMin: null, createdBy: "", ...extra });

async function main() {
  // ---- modelo (5 abas + instruções) ----
  for (const lang of ["en", "pt"] as const) {
    const h = BULK_HEADERS[lang];
    const bytes = await buildTemplate(lang);
    const wb = await readWorkbook(bytes.slice().buffer as ArrayBuffer);
    is(`modelo ${lang}: instruções e cinco abas, na ordem`, wb.sheetNames, [h.help, h.cells, h.families, h.machines, h.cellFlow, h.machineFlow]);
    const sheets = await Promise.all(wb.sheetNames.map((n) => wb.loadSheet(n)));
    const heads = (sh: XSheet, n: number) => Array.from({ length: n }, (_, i) => sh.rows.get(1)?.get(i + 1)?.value);
    is(`modelo ${lang}: títulos de cada aba`, [heads(sheets[1], 1), heads(sheets[2], 1), heads(sheets[3], 4), heads(sheets[4], 2), heads(sheets[5], 2)], [[...h.cellHead], [...h.familyHead], [...h.machineHead], [...h.cellFlowHead], [...h.machineFlowHead]]);
    const p = parseBulkSheets(sheets);
    is(`modelo ${lang}: o próprio modelo é reconhecido (Master data e fluxo) e vem sem linhas`, [p.master?.length, p.flow?.length, p.tooBig], [0, 0, false]);
    const help = sheets[0];
    const helpText = [...help.rows.values()].map((r) => String(r.get(1)?.value ?? ""));
    is(`modelo ${lang}: instruções preenchidas e com exemplo de duas famílias`, [helpText[0].length > 10, helpText.some((l) => l.includes("F1H") && l.includes("F2K"))], [true, true]);
    const parts = readZipParts(bytes);
    const xmlOf = async (i: number) => partText(parts.find((x) => x.name === `xl/worksheets/sheet${i}.xml`)!);
    const [mx, cfx, mfx, cx] = [await xmlOf(4), await xmlOf(5), await xmlOf(6), await xmlOf(2)];
    is(`modelo ${lang}: máquinas escolhem a célula numa lista e OEE/troca têm faixa`, [mx.includes(`sqref="B2:B2001"`) && mx.includes(`<formula1>'${h.cells}'!$A$2:$A$2001</formula1>`), mx.includes(`<formula1>1</formula1><formula2>100</formula2>`), mx.includes(`<formula2>1440</formula2>`)], [true, true, true]);
    is(`modelo ${lang}: fluxo de células usa a lista de células e não tem coluna de família`, [cfx.includes(`sqref="A2:B2001"`) && cfx.includes(`<formula1>'${h.cells}'!$A$2:$A$2001</formula1>`), cfx.includes(h.families), cfx.includes(`<c r="C1"`)], [true, false, false]);
    is(`modelo ${lang}: fluxo de máquinas usa a lista de máquinas (e não a de células)`, [mfx.includes(`<formula1>'${h.machines}'!$A$2:$A$2001</formula1>`), mfx.includes(h.cells)], [true, false]);
    is(`modelo ${lang}: aba de células não tem lista (é onde se cria)`, cx.includes("dataValidation"), false);
  }
  // ---- leitura ----
  const head = ["Type", "Name", "Cell (machines only)", "OEE (%)", "Changeover (min)"];
  const s1 = parseMasterSheet(
    sheetOf([
      head,
      ["Cell", "Jaqueta", null, null, null],
      ["Family", "F1H", null, null, null],
      ["Machine", "SD217", "Jaqueta", 90, 12],
      ["machine", "MF281", "Jaqueta", "85%", null],
      ["Máquina", "Prensa", null, 0.8, "5,5"],
      [null, null, null, null, null],
      ["Famly", "X", null, null, null],
      ["Cell", null, null, null, null],
      ["Machine", "Ruim", null, 150, null],
      ["Machine", "Ruim2", null, "abc", null],
      ["Machine", "Ruim3", null, 80, -3],
      ["Machine", "Ruim4", null, 80, "x"],
    ]),
  );
  is("leitura: achou os títulos", s1.headerFound, true);
  is("leitura: tipos (EN/PT, maiúsculas, acentos)", s1.rows.slice(0, 5).map((r) => r.kind), ["celula", "modelo", "maquina", "maquina", "maquina"]);
  is("leitura: OEE em 90, 85% e 0,8", s1.rows.slice(2, 5).map((r) => r.oee), [0.9, 0.85, 0.8]);
  is("leitura: troca com vírgula decimal", s1.rows[4].changeoverMin, 5.5);
  is("leitura: linha em branco é ignorada, número da linha da planilha preservado", s1.rows.map((r) => r.line), [2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]);
  is("leitura: tipo desconhecido", s1.rows[5].error?.startsWith('Type "Famly"') ?? false, true);
  is("leitura: sem nome", s1.rows[6].error, "Name is empty.");
  is("leitura: OEE fora da faixa", s1.rows[7].error, "OEE must be between 1 and 100 (%).");
  is("leitura: OEE que não é número", s1.rows[8].error, "OEE is not a number.");
  is("leitura: troca negativa", s1.rows[9].error?.startsWith("Changeover must be between"), true);
  is("leitura: troca que não é número", s1.rows[10].error, "Changeover is not a number.");
  is("leitura: sem os títulos", parseMasterSheet(sheetOf([["a", "b"], ["x", "y"]])).headerFound, false);
  is("leitura: títulos em português e abaixo de linhas de aviso", parseMasterSheet(sheetOf([["Carga"], [], ["Tipo", "Nome", "Célula", "OEE", "Troca"], ["Célula", "C1", null, null, null]])).rows.map((r) => [r.line, r.kind, r.name]), [[4, "celula", "C1"]]);
  is("OEE: 85 → 0,85; 0,5 → 0,5; 1 → 1; 0 e 101 inválidos", [oeeFraction(85), oeeFraction(0.5), oeeFraction(1), oeeFraction(0), oeeFraction(101)], [0.85, 0.5, 1, null, null]);

  // ---- plano ----
  const dict: DictItem[] = [
    item("celula", "Jaqueta"),
    item("maquina", "SD217", { parent: "Jaqueta", oee: 0.9, changeoverMin: 10 }),
    item("maquina", "MF281"),
    item("modelo", "F1H"),
  ];
  const rows: BulkRow[] = [
    { line: 2, kind: "celula", name: "Jaqueta", parent: "", oee: null, changeoverMin: null }, // já existe
    { line: 3, kind: "celula", name: "Rake 281", parent: "", oee: null, changeoverMin: null }, // nova
    { line: 4, kind: "celula", name: "rake 281", parent: "", oee: null, changeoverMin: null }, // repetida no arquivo
    { line: 5, kind: "modelo", name: "f1h", parent: "", oee: null, changeoverMin: null }, // já existe (sem diferenciar maiúsculas)
    { line: 6, kind: "maquina", name: "SD217", parent: "Rake 281", oee: 0.5, changeoverMin: 99 }, // já tem tudo: nada muda
    { line: 7, kind: "maquina", name: "MF281", parent: "Jaqueta", oee: 0.85, changeoverMin: 7 }, // completa o que falta
    { line: 8, kind: "maquina", name: "Prensa", parent: "Rake 281", oee: 0.8, changeoverMin: null }, // nova, célula só no arquivo
    { line: 9, kind: "maquina", name: "Torno", parent: "Célula que não existe", oee: null, changeoverMin: null }, // erro
    { line: 10, kind: "celula", name: "DEMO Cell 9", parent: "", oee: null, changeoverMin: null }, // demonstração
    { line: 11, kind: "maquina", name: "Fresa", parent: "DEMO Cell 1.1", oee: null, changeoverMin: null }, // demonstração
    { line: 12, kind: "maquina", name: "x".repeat(121), parent: "", oee: null, changeoverMin: null },
    { line: 13, kind: null, name: "?", parent: "", oee: null, changeoverMin: null, error: "Type is empty." },
  ];
  const plan = planBulk(rows, dict);
  is("plano: ação de cada linha", plan.map((p) => p.action), ["same", "add", "same", "same", "same", "fill", "add", "error", "error", "error", "error", "error"]);
  is("plano: completa só o que está vazio (célula, OEE, troca)", plan[5].patch, { parent: "Jaqueta", oee: 0.85, changeoverMin: 7 });
  is("plano: não sobrescreve o que já está preenchido", plan[4].action, "same");
  is("plano: máquina com célula só do arquivo vale", plan[6].action, "add");
  is("plano: célula inexistente é erro com o nome dela", plan[7].why, 'Cell "Célula que não existe" is not in Master data or in this file.');
  is("plano: demonstração nunca entra (nome ou célula)", [plan[8].why, plan[9].why], ["Demo names are never stored in Master data.", "Demo names are never stored in Master data."]);
  is("plano: contagem", countBy(plan), { add: 2, fill: 1, same: 4, error: 5 });
  is("plano: repetida no arquivo é ignorada", plan[2].why, "Repeated in the file.");
  const imp = toImportRows("89", plan, "Ana");
  is("linhas para gravar: células antes das máquinas, só as novas", imp.map((r) => `${r.Tipo.Value}:${r.Title}`), ["celula:Rake 281", "maquina:Prensa"]);
  is("linha gravada: planta, ativo, quem criou, célula e OEE da máquina", imp[1], { Title: "Prensa", Planta: "89", Tipo: { Value: "maquina" }, Pai: "Rake 281", Ativo: true, OEE: 0.8, CriadoPorNome: "Ana" });
  is("linha de célula não leva OEE nem célula-mãe", imp[0], { Title: "Rake 281", Planta: "89", Tipo: { Value: "celula" }, Pai: "", Ativo: true, CriadoPorNome: "Ana" });

  // ---- aba Fluxo ----
  const fhead = ["Type", "From", "To", "Families (optional)"];
  const f1 = parseFlowSheet(
    sheetOf([
      fhead,
      ["Cell", "Jaqueta", "Rake 281", null],
      ["Machine", "SD217", "MF281", "F1H; F2K"],
      ["Máquina", "MF281", "Prensa", "F1H, F1H"],
      [null, null, null, null],
      ["Line", "A", "B", null],
      ["Cell", "Jaqueta", null, null],
      ["Cell", "Jaqueta", "jaqueta", null],
      ["Cell", null, null, null],
      [null, "A", "B", null],
    ]),
  );
  is("fluxo leitura: achou os títulos", f1.headerFound, true);
  is("fluxo leitura: tipos e números das linhas", f1.rows.map((r) => [r.line, r.kind]), [[2, "celula"], [3, "maquina"], [4, "maquina"], [6, null], [7, "celula"], [8, "celula"], [9, "celula"], [10, null]]);
  is("fluxo leitura: famílias separadas por ; ou , e sem repetição", f1.rows.slice(1, 3).map((r) => r.families), [["F1H", "F2K"], ["F1H"]]);
  is("fluxo leitura: tipo desconhecido", f1.rows[3].error, 'Type "Line" is not Cell or Machine.');
  is("fluxo leitura: falta De ou Para", [f1.rows[4].error, f1.rows[6].error], ["From and To are both required.", "From and To are both required."]);
  is("fluxo leitura: De igual a Para (sem diferenciar maiúsculas)", f1.rows[5].error, "From and To are the same.");
  is("fluxo leitura: tipo vazio", f1.rows[7].error, "Type is empty.");
  is("fluxo leitura: títulos em português", parseFlowSheet(sheetOf([["Tipo", "De", "Para", "Famílias"], ["Célula", "A", "B", null]])).rows.map((r) => [r.kind, r.from, r.to]), [["celula", "A", "B"]]);
  is("fluxo leitura: sem os títulos", parseFlowSheet(sheetOf([["Type", "Name"], ["Cell", "A"]])).headerFound, false);

  const flowDict: DictItem[] = [
    item("celula", "Jaqueta"),
    item("celula", "Rake 281"),
    item("maquina", "SD217", { parent: "Jaqueta" }),
    item("maquina", "MF281", { parent: "Jaqueta" }),
    item("modelo", "F1H"),
    item("modelo", "F2K", { active: false }),
  ];
  const mk = (kind: "celula" | "maquina", from: string, to: string, families: string[] = []) => ({ line: 2, kind, from, to, families });
  const noMaster = planBulk([], flowDict);
  const existingLinks: PlantLink[] = [{ from: "M:sd217", to: "M:mf281", families: ["F1H"] }];
  const fp = planFlow(
    [
      mk("celula", "Jaqueta", "Rake 281"), // nova (todas as famílias)
      mk("celula", "jaqueta", "RAKE 281"), // repetida (sem diferenciar maiúsculas)
      mk("maquina", "SD217", "MF281", ["f1h"]), // já existe igual
      mk("maquina", "SD217", "MF281"), // sem famílias = todas: atualiza
      mk("celula", "Jaqueta", "SD217"), // célula → máquina: nome não é célula
      mk("maquina", "SD217", "Torno"), // máquina inexistente
      mk("celula", "Jaqueta", "Prensa"), // célula só no arquivo? não está
      mk("maquina", "MF281", "SD217", ["Outra"]), // família inexistente
      mk("celula", "DEMO Cell 1", "Jaqueta"), // demonstração
    ],
    flowDict,
    noMaster,
    existingLinks,
  );
  is("fluxo plano: ação de cada linha", fp.actions.map((a) => a.action), ["add", "same", "same", "same", "error", "error", "error", "error", "error"]);
  is("fluxo plano: ligações finais (ids de nó, minúsculas, sem duplicar)", fp.next, [{ from: "M:sd217", to: "M:mf281", families: ["F1H"] }, { from: "C:jaqueta", to: "C:rake 281" }]);
  is("fluxo plano: o par repetido não vira ligação nova", fp.actions[1].why, "Already in the flow.");
  is("fluxo plano: nunca mistura célula e máquina", fp.actions[4].why, 'Cell "SD217" is not in Master data or in this file.');
  is("fluxo plano: máquina que não existe", fp.actions[5].why, 'Machine "Torno" is not in Master data or in this file.');
  is("fluxo plano: família que não existe", fp.actions[7].why, 'Family "Outra" is not in Master data or in this file.');
  is("fluxo plano: demonstração nunca entra", fp.actions[8].why, "Demo names are never stored in Master data.");
  is("fluxo plano: contagem", countFlow(fp.actions), { add: 1, merge: 0, same: 3, error: 5 });
  is("fluxo plano: linha sem família num par que o app restringiu a uma família não amplia para todas", fp.next[0].families, ["F1H"]);
  is("fluxo plano: não altera a lista recebida", existingLinks, [{ from: "M:sd217", to: "M:mf281", families: ["F1H"] }]);

  // nomes que entram na mesma planilha (aba Master data) valem na aba Fluxo
  const withFile = planBulk(
    [
      { line: 2, kind: "celula", name: "Nova Célula", parent: "", oee: null, changeoverMin: null },
      { line: 3, kind: "maquina", name: "Torno", parent: "Nova Célula", oee: null, changeoverMin: null },
      { line: 4, kind: "modelo", name: "F9", parent: "", oee: null, changeoverMin: null },
      { line: 5, kind: "maquina", name: "Ruim", parent: "Não existe", oee: null, changeoverMin: null }, // erro: não entra
    ],
    flowDict,
  );
  const fp2 = planFlow([mk("celula", "Nova Célula", "Jaqueta", ["F9"]), mk("maquina", "Torno", "SD217", ["F1H", "F9"]), mk("maquina", "Ruim", "SD217")], flowDict, withFile, []);
  is("fluxo plano: nomes criados na mesma planilha são aceitos", fp2.actions.map((a) => a.action), ["add", "add", "error"]);
  is("fluxo plano: o acento do nome é preservado no id do nó (igual ao fluxograma)", fp2.next.map((l) => `${l.from}>${l.to}`), ["C:nova célula>C:jaqueta", "M:torno>M:sd217"]);
  is("fluxo plano: famílias gravadas com o nome do Master data", fp2.next.map((l) => l.families), [["F9"], ["F1H", "F9"]]);
  is("fluxo plano: máquina que falhou na aba Master data não vale no Fluxo", fp2.actions[2].why, 'Machine "Ruim" is not in Master data or in this file.');
  is("fluxo plano: item inativo não vale como família", planFlow([mk("celula", "Jaqueta", "Rake 281", ["F2K"])], flowDict, noMaster, []).actions[0].action, "error");
  is("fluxo plano: soma famílias à ligação existente", planFlow([mk("maquina", "SD217", "MF281", ["F9"])], flowDict, withFile, existingLinks).next, [{ from: "M:sd217", to: "M:mf281", families: ["F1H", "F9"] }]);

  // ---- abas novas: uma coisa por aba, reconhecidas pelos títulos ----
  const pb = parseBulkSheets([
    sheetOf([["Instructions"], ["1 Cells: Jaqueta | Rake 281"], ["2 Families: F1H | F2K"]]), // instruções: ignorada
    sheetOf([["Cell"], ["Jaqueta"], ["Rake 281"], [null], ["Montagem"]]),
    sheetOf([["Family"], ["F1H"], ["F2K"]]),
    sheetOf([["Machine", "Cell", "OEE (%)", "Changeover (min)"], ["SD217", "Jaqueta", 90, 12], ["Prensa", "Rake 281", "80%", null], ["Ruim", "Jaqueta", 150, null], [null, "Jaqueta", null, null], ["Solta", null, null, null]]),
    sheetOf([["From cell", "To cell", "Family (optional)"], ["Jaqueta", "Rake 281", "F1H"], ["Jaqueta", "Rake 281", "F2K; F1H"], ["Jaqueta", null, null], ["Jaqueta", "jaqueta", null]]),
    sheetOf([["From machine", "To machine", "Family (optional)"], ["SD217", "Prensa", null]]),
  ]);
  is("abas novas: itens do Master data na ordem das abas", pb.master?.map((r) => `${r.kind}:${r.name}`), ["celula:Jaqueta", "celula:Rake 281", "celula:Montagem", "modelo:F1H", "modelo:F2K", "maquina:SD217", "maquina:Prensa", "maquina:Ruim", "maquina:", "maquina:Solta"]);
  is("abas novas: número da linha da planilha e nome da aba", [pb.master?.[2].line, pb.master?.[2].sheet], [5, "S"]);
  is("abas novas: máquina com célula, OEE e troca; OEE em %", [pb.master?.[5].parent, pb.master?.[5].oee, pb.master?.[5].changeoverMin, pb.master?.[6].oee], ["Jaqueta", 0.9, 12, 0.8]);
  is("abas novas: erros da máquina (OEE fora da faixa, sem nome)", [pb.master?.[7].error, pb.master?.[8].error], ["OEE must be between 1 and 100 (%).", "Name is empty."]);
  is("abas novas: máquina sem célula é permitida", [pb.master?.[9].parent, pb.master?.[9].error], ["", undefined]);
  is("abas novas: fluxo de células e de máquinas, cada um com o seu tipo", pb.flow?.map((r) => `${r.kind}:${r.from}>${r.to}:${r.families.join("+")}`), ["celula:Jaqueta>Rake 281:F1H", "celula:Jaqueta>Rake 281:F2K+F1H", "celula:Jaqueta>:", "celula:Jaqueta>jaqueta:", "maquina:SD217>Prensa:"]);
  is("abas novas: fluxo sem destino e com De = Para dão erro", [pb.flow?.[2].error, pb.flow?.[3].error], ["From and To are both required.", "From and To are the same."]);
  is("abas novas: em português", parseBulkSheets([sheetOf([["Máquina", "Célula", "OEE (%)", "Troca (min)"], ["A", "B", null, 5]]), sheetOf([["De célula", "Para célula", "Família (opcional)"], ["X", "Y", "Z"]]), sheetOf([["Família"], ["Z"]])]).master?.map((r) => `${r.kind}:${r.name}:${r.changeoverMin}`), ["maquina:A:5", "modelo:Z:null"]);
  is("abas novas: formato antigo (Tipo/Nome e Tipo/De/Para) continua valendo", [parseBulkSheets([sheetOf([head, ["Cell", "A", null, null, null]]), sheetOf([fhead, ["Cell", "A", "B", null]])]).master?.length, parseBulkSheets([sheetOf([head, ["Cell", "A", null, null, null]]), sheetOf([fhead, ["Cell", "A", "B", null]])]).flow?.length], [1, 1]);
  is("abas novas: planilha sem nenhuma aba do modelo", parseBulkSheets([sheetOf([["a", "b"], ["x", "y"]])]), { master: null, flow: null, tooBig: false });
  is("abas novas: aba com mais linhas que o limite", parseBulkSheets([sheetOf([["Cell"], ...Array.from({ length: 2001 }, (_, i) => [`C${i}`])])]).tooBig, true);

  // duas famílias na mesma ligação = duas linhas; o plano soma as famílias
  const famDict = [...flowDict.filter((i) => i.name !== "F2K"), item("modelo", "F2K")];
  const twoFam = planFlow(pb.flow!.slice(0, 2), famDict, planBulk([], famDict), []);
  is("duas linhas do mesmo par somam as famílias", [twoFam.actions.map((a) => a.action), twoFam.next], [["add", "merge"], [{ from: "C:jaqueta", to: "C:rake 281", families: ["F1H", "F2K"] }]]);

  // ---- modelo preenchido com os dados atuais: enviado de volta, nada muda ----
  const cur: DictItem[] = [
    item("celula", "Jaqueta"),
    item("celula", "Rake 281"),
    item("celula", "Antiga", { active: false }),
    item("modelo", "F1H"),
    item("modelo", "F2K"),
    item("maquina", "SD217", { parent: "Jaqueta", oee: 0.875, changeoverMin: 12 }),
    item("maquina", "Prensa", { parent: "Rake 281" }),
  ];
  const curLinks: PlantLink[] = [
    { from: "C:jaqueta", to: "C:rake 281", families: ["F1H", "F2K"] },
    { from: "M:sd217", to: "M:prensa" },
    { from: "C:jaqueta", to: "C:fantasma" }, // célula que não está no Master data: fica de fora do modelo
    { from: "C:jaqueta", to: "M:prensa" }, // mistura: nunca entra
  ];
  const td = templateDataFrom(cur, curLinks);
  is("dados do modelo: só itens ativos, em ordem", [td.cells, td.families, td.machines.map((m) => m.name)], [["Jaqueta", "Rake 281"], ["F1H", "F2K"], ["Prensa", "SD217"]]);
  is("dados do modelo: OEE em %, uma linha por ligação (sem família; ela fica no app)", [td.machines[1].oee, td.cellLinks, td.machineLinks], [87.5, [{ from: "Jaqueta", to: "Rake 281" }], [{ from: "SD217", to: "Prensa" }]]);
  for (const lang of ["en", "pt"] as const) {
    const wb3 = await readWorkbook((await buildTemplate(lang, td)).slice().buffer as ArrayBuffer);
    const back = parseBulkSheets(await Promise.all(wb3.sheetNames.map((n) => wb3.loadSheet(n))));
    const pl = planBulk(back.master!, cur);
    const fl = planFlow(back.flow!, cur, pl, curLinks.slice(0, 2));
    is(`modelo com dados ${lang}: lido de volta tem tudo e sem erros`, [back.master!.length, back.flow!.length, back.master!.every((r) => !r.error), back.flow!.every((r) => !r.error)], [6, 2, true, true]);
    is(`modelo com dados ${lang}: reenviar sem mexer não muda nada`, [countBy(pl), countFlow(fl.actions)], [{ add: 0, fill: 0, same: 6, error: 0 }, { add: 0, merge: 0, same: 2, error: 0 }]);
    is(`modelo com dados ${lang}: as ligações continuam iguais (a ligação com famílias não vira "todas")`, fl.next, curLinks.slice(0, 2));
  }
  // ---- fluxo sem coluna de família (modelo atual) ----
  const nf = parseBulkSheets([sheetOf([["From cell", "To cell"], ["Jaqueta", "Rake 281"], ["Rake 281", null]]), sheetOf([["De máquina", "Para máquina"], ["SD217", "MF281"]])]);
  is("fluxo atual: duas colunas, sem família", nf.flow?.map((r) => `${r.kind}:${r.from}>${r.to}:${r.families.length}:${r.error ?? ""}`), ["celula:Jaqueta>Rake 281:0:", "celula:Rake 281>:0:From and To are both required.", "maquina:SD217>MF281:0:"]);
  const nfp = planFlow(nf.flow!, flowDict, planBulk([], flowDict), [{ from: "C:jaqueta", to: "C:rake 281", families: ["F1H"] }]);
  is("fluxo atual: par que já existe com família fica como está; par novo entra para todas as famílias", [nfp.actions.map((a) => a.action), nfp.next], [["same", "error", "add"], [{ from: "C:jaqueta", to: "C:rake 281", families: ["F1H"] }, { from: "M:sd217", to: "M:mf281" }]]);
  console.log(`\n${ok} ok, ${fail} falhas`);
  if (fail) process.exitCode = 1;
}
void main();