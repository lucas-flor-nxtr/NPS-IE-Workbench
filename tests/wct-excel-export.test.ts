// Exportação do WCT para o modelo Excel da Nexteer: ida e volta com a importação e preservação das partes do modelo
// (macros, gráficos…). Usa o modelo oficial em src/assets; rode com o diretório atual em preview-mock (ou WCT_TEMPLATE=caminho).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildFromWct, parseWctFile } from "../src/lib/wct-excel-import";
import { WCT_EXPORT_MIX, WctExportError, exportFileName, exportModelOptions, exportWctToExcel, patchSheetXml, planRows, ROW_CAPACITY } from "../src/lib/wct-excel-export";
import { crc32, partBytes, partText, readZipParts } from "../src/lib/zip-write";
import type { WorkElement, YamazumiData } from "../src/lib/yamazumi-domain";

let ok = 0;
let fail = 0;
const is = (cond: boolean, msg: string) => {
  if (cond) ok++;
  else {
    fail++;
    console.log("FALHA", msg);
  }
};
const near = (a: number | null | undefined, b: number, msg: string) => is(a != null && Math.abs(a - b) < 1e-4, `${msg} (${a} ≠ ${b})`);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** confere que o XML está bem formado: tags abertas e fechadas na ordem */
function wellFormed(xml: string): boolean {
  const stack: string[] = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    if (m[4]) continue;
    if (m[1]) {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2]);
  }
  return stack.length === 0;
}

const templatePath = process.env.WCT_TEMPLATE ?? resolve(process.cwd(), "src/assets/wct-template.xlsm");
const template = new Uint8Array(readFileSync(templatePath));
const el = (id: string, op: string, name: string, type: WorkElement["activityType"], m1: number, m2: number, machine?: string): WorkElement => ({
  id,
  operatorId: op,
  name,
  valueCategory: type === "WALK" || type === "WAIT" ? "NVA" : "VA",
  activityType: type,
  ...(machine ? { machine } : {}),
  times: { M1: m1, M2: m2 },
});
const data = (): YamazumiData => ({
  modelMode: "OVERLAY",
  models: [
    { model: "M1", mixPercent: 100 },
    { model: "M2", mixPercent: 100 },
  ],
  operators: [
    { id: "o1", label: "Op 1" },
    { id: "o2", label: "Op 2" },
    { id: "o3", label: "Op 3" },
  ],
  elements: [
    el("a", "o1", "Pegar peça", "MANUAL", 4, 4.5),
    el("b", "o1", "Prensar", "MACHINE", 12, 12.25, "Station 20"),
    el("c", "o1", "Andar até a bancada", "WALK", 2, 2),
    el("d", "o2", 'Montar & fixar <A> "x" ação', "MANUAL", 10, 10.5, "Press A"),
    el("e", "o2", "Esperar a máquina", "WAIT", 3, 3.2),
    el("f", "o3", "Inspecionar", "MANUAL", 7, 7),
  ],
});

(async () => {
  // ---- o modelo é o oficial e tem macros ----
  const tParts = readZipParts(template);
  is(tParts.some((p) => p.name === "xl/vbaProject.bin") && tParts.some((p) => p.name === "xl/calcChain.xml"), "modelo oficial: tem macros e calcChain");

  // ---- plano de linhas ----
  const plan = planRows(data(), "M2");
  is(plan.rows.length === 11 && plan.rows[0].kind === "title" && plan.rows[0].text === "Op 1" && plan.rows[4].kind === "blank" && plan.rows[5].kind === "title", "plano: título, elementos, linha em branco entre operadores (11 linhas)");
  is(plan.machineNumbers.map((m) => `${m.no}=${m.name}`).join() === "1=Press A,20=Station 20", `plano: Station 20 mantém o 20; Press A recebe o menor livre (${plan.machineNumbers.map((m) => `${m.no}=${m.name}`).join()})`);
  is(exportModelOptions(data()).map((o) => o.value).join() === "M1,M2", "opções de modelo: um por modelo");
  is(exportModelOptions({ ...data(), modelMode: "WEIGHTED_MIX" }).map((o) => o.value).join("|") === `${WCT_EXPORT_MIX}|M1|M2`, "opções de modelo: mix ponderado primeiro");

  // ---- exportar e reimportar ----
  const out = await exportWctToExcel(template, { name: "Célula 5 — rev <1>", data: data(), targetCt: 40, model: "M2", date: new Date(2026, 11, 22) });
  is(out.operators === 3 && out.elements === 6 && out.omitted.length === 0 && out.noTime.length === 0, "resultado: 3 operadores, 6 elementos, nada de fora");
  is(out.modelLabel === "M2" && out.sheet === "SWC-NO STD MOTION Template", "resultado: modelo e aba");
  const file = await parseWctFile(out.bytes.slice().buffer as ArrayBuffer);
  const sh = file.sheets[0];
  is(!!sh && sh.processName === "Célula 5 — rev <1>", "volta: nome do processo (com caracteres especiais)");
  is(sh.project === "M2" && sh.targetCt === 40, "volta: projeto = modelo e takt digitado");
  is(sh.operatorCount === 3 && sh.rows.length === 6, `volta: 3 operadores e 6 elementos (${sh.operatorCount}/${sh.rows.length})`);
  is(sh.titles.join("|") === "Op 1|Op 2|Op 3", "volta: títulos dos operadores");
  const src = data().elements;
  sh.rows.forEach((r, i) => {
    const e = src[i];
    is(r.name === e.name, `volta: nome do elemento ${i + 1}`);
    is(r.type === e.activityType, `volta: tipo do elemento ${i + 1}`);
    near(r.seconds, e.times.M2, `volta: tempo do elemento ${i + 1}`);
    is(r.operator === Number(e.operatorId.slice(1)) - 1, `volta: operador do elemento ${i + 1}`);
  });
  is(sh.rows.map((r) => r.station).join("|") === "|20||1||", `volta: números de máquina (${sh.rows.map((r) => r.station).join("|")})`);
  const built = buildFromWct(sh, "M2", "Station");
  is(built.error === null && built.operators.length === 3 && built.elements.length === 6, "volta: monta operadores e elementos");
  is(built.elements.every((e, i) => Math.abs((e.times.M2 ?? 0) - src[i].times.M2) < 1e-4), "volta: os tempos do modelo exportado voltam iguais");
  is(built.elements[1].machine === "Station 20" && built.elements[3].machine === "Station 1", "volta: máquinas viram estações pelo número");

  // ---- o que não mudou continua byte a byte ----
  const oParts = readZipParts(out.bytes);
  const changed = new Set(["xl/worksheets/sheet5.xml", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "[Content_Types].xml", "xl/calcChain.xml"]);
  const kept = tParts.filter((p) => !changed.has(p.name));
  is(kept.length > 100, `partes do modelo mantidas (${kept.length})`);
  is(
    kept.every((p) => {
      const q = oParts.find((x) => x.name === p.name);
      return !!q && q.method === p.method && q.crc === p.crc && q.usize === p.usize && same(q.raw, p.raw);
    }),
    "partes não alteradas idênticas byte a byte (comprimidas)",
  );
  const vbaT = tParts.find((p) => p.name === "xl/vbaProject.bin")!;
  const vbaO = oParts.find((p) => p.name === "xl/vbaProject.bin")!;
  is(!!vbaO && same(await partBytes(vbaO), await partBytes(vbaT)) && vbaO.usize === 349696, "macros (vbaProject.bin) preservadas");
  is(oParts.map((p) => p.name).join("|") === tParts.filter((p) => p.name !== "xl/calcChain.xml").map((p) => p.name).join("|"), "mesma ordem das partes, sem a calcChain");
  let crcOk = true;
  for (const p of oParts) if (crc32(await partBytes(p)) !== p.crc || (await partBytes(p)).length !== p.usize) crcOk = false;
  is(crcOk, "CRC e tamanho de todas as partes conferem");

  // ---- partes alteradas bem formadas ----
  const wb = await partText(oParts.find((p) => p.name === "xl/workbook.xml")!);
  const rels = await partText(oParts.find((p) => p.name === "xl/_rels/workbook.xml.rels")!);
  const types = await partText(oParts.find((p) => p.name === "[Content_Types].xml")!);
  const sheet = await partText(oParts.find((p) => p.name === "xl/worksheets/sheet5.xml")!);
  is(wellFormed(wb) && wellFormed(rels) && wellFormed(types) && wellFormed(sheet), "XML das partes alteradas bem formado");
  is(/<calcPr[^>]*fullCalcOnLoad="1"/.test(wb), "recálculo ao abrir");
  is(!/calcChain/.test(rels) && !/calcChain/.test(types), "calcChain removida das relações e dos tipos");
  is(/<c r="AT6" s="229"><v>40<\/v><\/c>/.test(sheet), "takt digitado no lugar da fórmula");
  is(/<c r="Y15" s="143"\/>/.test(sheet) && /<c r="Y19" s="143"\/>/.test(sheet) && /<c r="Y11" s="143"><f/.test(sheet) && /<c r="Y16" s="143"[^>]*><f/.test(sheet), "linhas em branco entre operadores com número de operador vazio (separam operadores no Excel); as demais mantêm a fórmula");
  is(/<c r="D4" s="252"><v>46378<\/v><\/c>/.test(sheet), "data do modelo = serial do Excel de 22/12/2026");
  is((sheet.match(/<f\b/g) ?? []).length > 1000, "as fórmulas do modelo continuam na aba");

  // ---- valores nas colunas calculadas (U a Z), mesmo sem recálculo ----
  // linhas: 11 título Op 1 | 12 Pegar (manual 4,5) | 13 Prensar (máquina 12,25) | 14 Andar (caminhada 2) | 15 em branco |
  //         16 título Op 2 | 17 Montar (manual 10,5) | 18 Esperar (espera 3,2) | 19 em branco | 20 título Op 3 | 21 Inspecionar (manual 7)
  const cached = (ref: string) => {
    const m = new RegExp(`<c r="${ref}"[^>]*?>(?:<f\\b[^>]*?(?:/>|>[\\s\\S]*?</f>))?<v>([^<]*)</v></c>`).exec(sheet);
    return m ? m[1] : null;
  };
  const exp: [string, string][] = [
    ["U12", "4.5"], ["U17", "10.5"], ["U21", "7"], ["U13", "0"], ["V13", "12.25"], ["V12", "0"], ["W14", "2"], ["X18", "3.2"],
    ["Y11", "1"], ["Y12", "1"], ["Y13", "1"], ["Y14", "1"], ["Y16", "2"], ["Y17", "2"], ["Y18", "2"], ["Y20", "3"], ["Y21", "3"], ["Y22", ""], ["Y30", ""],
    ["Z11", "0"], ["Z12", "4.5"], ["Z13", "4.5"], ["Z14", "6.5"], ["Z15", "0"], ["Z17", "10.5"], ["Z18", "13.7"], ["Z19", "0"], ["Z21", "7"], ["Z22", "0"],
    ["AN12", "0"], ["AN14", "4.5"], ["AN18", "10.5"], ["AN22", "7"],
    ["U37", "22"], ["W37", "2"], ["X37", "3.2"], ["AP6", "13.7"], ["AT7", "13.7"], ["AR5", ""],
  ];
  const wrong = exp.filter(([ref, v]) => cached(ref) !== v).map(([ref, v]) => `${ref}: ${cached(ref)} ≠ ${v}`);
  is(wrong.length === 0, `valores guardados nas colunas calculadas (${wrong.join("; ")})`);
  is(cached("AT6") === "40", "takt constante em AT6");
  is(/<c r="V13"[^>]*><f t="shared"/.test(sheet) && /<c r="Y12" s="143"><f/.test(sheet), "as fórmulas continuam nas colunas calculadas (só o valor guardado muda)");
  is(!/<c r="Y12"[^>]*t="str"/.test(sheet) && /<c r="Y22"[^>]*t="str"><f[^>]*>[^<]*<\/f><v><\/v><\/c>/.test(sheet), "Operator # numérico sem tipo texto; vazio como texto");

  // ---- mix, sem tempo, vários casos ----
  const mixData: YamazumiData = { ...data(), modelMode: "WEIGHTED_MIX", models: [{ model: "M1", mixPercent: 60 }, { model: "M2", mixPercent: 40 }] };
  const mix = await exportWctToExcel(template, { name: "Mix", data: mixData, targetCt: null, model: WCT_EXPORT_MIX });
  const mixSheet = (await parseWctFile(mix.bytes.slice().buffer as ArrayBuffer)).sheets[0];
  is(mix.modelLabel === "Mix" && mixSheet.project === "Mix", "mix: projeto = Mix");
  near(mixSheet.rows[0].seconds, 0.6 * 4 + 0.4 * 4.5, "mix: tempo ponderado");
  is(mixSheet.targetCt === null, "sem takt: nada digitado (as fórmulas do modelo ficam)");

  const noTimeData = data();
  noTimeData.elements[2].times = {};
  const nt = await exportWctToExcel(template, { name: "Sem tempo", data: noTimeData, targetCt: 30, model: "M1" });
  is(nt.noTime.join() === "Andar até a bancada", "elemento sem tempo é avisado");

  // ---- capacidade da tabela (25 linhas) ----
  const big = (n: number[]): YamazumiData => {
    const d = data();
    d.operators = n.map((_, i) => ({ id: `p${i}`, label: `Op ${i + 1}` }));
    d.elements = n.flatMap((c, i) => Array.from({ length: c }, (_, k) => el(`e${i}_${k}`, `p${i}`, `E${i + 1}.${k + 1}`, "MANUAL", 1, 2)));
    return d;
  };
  const fit = await exportWctToExcel(template, { name: "Cheio", data: big([12, 12, 12]), targetCt: null, model: "M1" });
  is(fit.operators === 2 && fit.elements === 24 && fit.omitted.length === 1 && fit.omitted[0].operator === "Op 3" && fit.omitted[0].elements === 12, "tabela cheia: o operador que não cabe fica de fora e é avisado");
  const fitSheet = (await parseWctFile(fit.bytes.slice().buffer as ArrayBuffer)).sheets[0];
  is(fitSheet.operatorCount === 2 && fitSheet.rows.length === 24 && fitSheet.titles.join("|") === "|", "tabela cheia: 2 operadores e 24 elementos (sem as linhas de título, para caber)");
  const exact = await exportWctToExcel(template, { name: "Exato", data: big([12, 12]), targetCt: null, model: "M1" });
  is(exact.omitted.length === 0 && exact.operators === 2 && ROW_CAPACITY === 25, "12 + 12 elementos + 1 linha em branco = 25 linhas cabem");
  const over = await exportWctToExcel(template, { name: "Passou", data: big([13, 12]), targetCt: null, model: "M1" });
  is(over.operators === 1 && over.omitted.length === 1 && over.omitted[0].operator === "Op 2", "13 + 12 elementos + 1 linha = 26: o segundo operador fica de fora");
  let code = "";
  try {
    await exportWctToExcel(template, { name: "Enorme", data: big([30]), targetCt: null, model: "M1" });
  } catch (e) {
    code = e instanceof WctExportError ? e.code : "outro";
  }
  is(code === "NO_FIT", `primeiro operador maior que a tabela: erro NO_FIT (${code})`);
  const errCode = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      return "";
    } catch (e) {
      return e instanceof WctExportError ? e.code : "outro";
    }
  };
  is((await errCode(() => exportWctToExcel(template, { name: "x", data: { ...data(), elements: [] }, targetCt: null, model: "M1" }))) === "NO_ELEMENTS", "sem elementos: erro NO_ELEMENTS");
  is((await errCode(() => exportWctToExcel(template, { name: "x", data: data(), targetCt: null, model: "XX" }))) === "NO_MODEL", "modelo inexistente: erro NO_MODEL");
  const ole = new Uint8Array(64);
  ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  is((await errCode(() => exportWctToExcel(ole, { name: "x", data: data(), targetCt: null, model: "M1" }))) === "PROTECTED", "arquivo protegido (OLE): erro PROTECTED");
  is((await errCode(() => exportWctToExcel(new Uint8Array(100), { name: "x", data: data(), targetCt: null, model: "M1" }))) === "BROKEN", "arquivo que não é zip: erro BROKEN");

  // ---- edição de XML ----
  const xml = '<sheetData><row r="3" spans="1:3"><c r="A3" s="5" t="s"><v>0</v></c><c r="C3" s="7"><f>1+1</f><v>2</v></c></row><row r="4"/></sheetData>';
  const p = patchSheetXml(
    xml,
    new Map([
      ["B3", { t: "n", v: 1.5 }],
      ["C3", { t: "blank" }],
      ["A4", { t: "s", v: "a<b" }],
    ]),
  );
  is(p.includes('<c r="A3" s="5" t="s"><v>0</v></c><c r="B3"><v>1.5</v></c><c r="C3" s="7"/></row>'), "XML: célula nova entra na ordem e a antiga perde a fórmula mantendo o estilo");
  is(p.includes('<row r="4"><c r="A4" t="inlineStr"><is><t xml:space="preserve">a&lt;b</t></is></c></row>') && wellFormed(p), "XML: linha vazia é preenchida e o texto é escapado");

  is(exportFileName('Célula 5 / rev:1 "x"') === "Celula 5 rev1 x - WCT.xlsm" && exportFileName("***") === "WCT - WCT.xlsm", "nome do arquivo seguro");

  // para abrir no Excel e conferir a olho: WCT_EXPORT_OUT=pasta (o arquivo gerado é gravado lá)
  if (process.env.WCT_EXPORT_OUT) writeFileSync(resolve(process.env.WCT_EXPORT_OUT, "exportado.xlsm"), out.bytes);

  console.log(`${ok} ok, ${fail} falha(s).`);
  if (fail) process.exit(1);
})().catch((e) => {
  console.log("ERRO", e);
  process.exit(1);
});
