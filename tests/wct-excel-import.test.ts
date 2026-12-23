// Importação do WCT (Excel): leitor de .xlsx/.xlsm sem dependências e leitura da tabela SWC da Nexteer.
// Os arquivos de teste são montados aqui mesmo (zip + XML mínimos), sem usar nenhuma planilha real.
import { deflateRawSync } from "node:zlib";
import { buildFromWct, parseWctFile } from "../src/lib/wct-excel-import";
import { XlsxError, colIndex, colLetters, readWorkbook } from "../src/lib/xlsx-read";
import { applyStationNames, pendingStations } from "../src/lib/wct-stations";
import type { YamazumiData } from "../src/lib/yamazumi-domain";

let ok = 0;
let fail = 0;
const is = (cond: boolean, msg: string) => {
  if (cond) ok++;
  else {
    fail++;
    console.log("FALHA", msg);
  }
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// ---------- montagem de um .xlsx mínimo ----------
const enc = new TextEncoder();
function u16(n: number) {
  return [n & 255, (n >> 8) & 255];
}
function u32(n: number) {
  return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
}
function zip(files: { name: string; data: Uint8Array; deflate?: boolean }[]): ArrayBuffer {
  const parts: number[] = [];
  const central: number[] = [];
  for (const f of files) {
    const name = [...enc.encode(f.name)];
    const body = f.deflate ? new Uint8Array(deflateRawSync(f.data)) : f.data;
    const offset = parts.length;
    const method = f.deflate ? 8 : 0;
    parts.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(method), ...u16(0), ...u16(0), ...u32(0), ...u32(body.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...name, ...body);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(method), ...u16(0), ...u16(0), ...u32(0), ...u32(body.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name);
  }
  const cdStart = parts.length;
  const all = [...parts, ...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(cdStart), ...u16(0)];
  return new Uint8Array(all).buffer;
}

type CellSpec = string | number | { f: true; v?: number | string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function sheetXml(cells: Record<string, CellSpec>, shared: string[]): string {
  const rows = new Map<number, string[]>();
  for (const [ref, spec] of Object.entries(cells)) {
    const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
    let xml: string;
    if (typeof spec === "number") xml = `<c r="${ref}"><v>${spec}</v></c>`;
    else if (typeof spec === "string") {
      let i = shared.indexOf(spec);
      if (i < 0) i = shared.push(spec) - 1;
      xml = `<c r="${ref}" t="s"><v>${i}</v></c>`;
    } else xml = `<c r="${ref}"><f>1+1</f>${spec.v === undefined ? "" : `<v>${spec.v}</v>`}</c>`;
    const r = Number(m[2]);
    rows.set(r, [...(rows.get(r) ?? []), xml]);
  }
  const body = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([r, c]) => `<row r="${r}">${c.join("")}</row>`).join("");
  return `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

function workbook(sheets: { name: string; cells: Record<string, CellSpec> }[], opts: { deflate?: boolean } = {}): ArrayBuffer {
  const shared: string[] = [];
  const sheetFiles = sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s.cells, shared)), deflate: opts.deflate }));
  const wb = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join("")}</sheets></workbook>`;
  const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join("")}</Relationships>`;
  const ss = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`;
  return zip([
    { name: "xl/workbook.xml", data: enc.encode(wb), deflate: opts.deflate },
    { name: "xl/_rels/workbook.xml.rels", data: enc.encode(rels) },
    { name: "xl/sharedStrings.xml", data: enc.encode(ss), deflate: opts.deflate },
    ...sheetFiles,
  ]);
}

/** Cabeçalho e campos do modelo SWC; `rows` completa a partir da linha 10. */
function swc(extra: Record<string, CellSpec>, opts: { takt?: CellSpec } = {}): Record<string, CellSpec> {
  const c: Record<string, CellSpec> = {
    C4: "Date:",
    D4: 45813,
    C5: "Project:",
    D5: "P-100",
    B6: "Process Name:",
    D6: "Linea A",
    AS6: "Takt Time (TT):",
    AT6: opts.takt ?? { f: true, v: 34 },
    AS7: "Design CT (DCT):",
    AT7: { f: true, v: 34 },
    AO6: "Max Operator CT:",
    AP6: { f: true, v: 34 },
    AO7: "Number of Pcs/Cycle:",
    AP7: 1,
    B9: "Task ID",
    C9: "Machine No.",
    E9: "Work Elements",
    I9: "Type",
    U9: "Manual Work",
    V9: "Machine Element Time",
    W9: "Walk Time",
    X9: "Forced Wait for Machine Cycle",
    B10: 0,
    D10: 0,
  };
  "JKLMNOPQRS".split("").forEach((col, i) => (c[`${col}9`] = i + 1));
  return { ...c, ...extra };
}

const sample = swc({
  // operador 1
  C11: 1, D11: "Station A job", J11: 0,
  C12: 1, D12: "Pick part", I12: "Manual", J12: 2, K12: 2, L12: 2, U12: { f: true, v: 2 },
  C13: 1, D13: "Machine cycle", I13: "Machine", J13: 6, K13: 4, V13: { f: true, v: 5 },
  C14: 1, D14: "Walk to bench", I14: "Walk", J14: 1, W14: { f: true, v: 1 },
  // linha em branco (15) separa os operadores
  C16: 2, D16: "Station B job",
  C17: 2, D17: "Load", I17: "Manual", J17: 3, K17: 5, // U17 sem fórmula: o Excel não soma
  D18: "Torque", J18: 2, // sem tipo
  C19: 2, D19: "Wait for machine", I19: "Wait", // sem leituras
  C21: "Non-cyclic Work Elements",
  D22: "Ignored after the marker", I22: "Manual", J22: 9,
});

async function main() {
  // --- colunas ---
  is(colIndex("A") === 1 && colIndex("Z") === 26 && colIndex("AA") === 27 && colIndex("CK") === 89, "colIndex");
  is(colLetters(1) === "A" && colLetters(27) === "AA" && colLetters(89) === "CK", "colLetters");

  // --- leitor (zip: armazenado e comprimido) ---
  for (const deflate of [false, true]) {
    const wb = await readWorkbook(workbook([{ name: "SWC-NO STD MOTION Template", cells: sample }], { deflate }));
    is(wb.sheetNames.length === 1 && wb.sheetNames[0] === "SWC-NO STD MOTION Template", `abas (deflate=${deflate})`);
    const sh = await wb.loadSheet("SWC-NO STD MOTION Template");
    is(sh.rows.get(12)?.get(4)?.value === "Pick part", `texto lido (deflate=${deflate})`);
    is(sh.rows.get(12)?.get(10)?.value === 2, "número lido");
    is(sh.rows.get(12)?.get(21)?.formula === true, "fórmula detectada");
    is(sh.rows.get(17)?.get(21) === undefined, "célula vazia sem fórmula não existe");
  }

  // --- arquivo inválido ---
  const protectedFile = new Uint8Array(2000);
  protectedFile.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const code = async (buf: ArrayBuffer) => {
    try {
      await readWorkbook(buf);
      return "ok";
    } catch (e) {
      return e instanceof XlsxError ? e.code : "other";
    }
  };
  is((await code(protectedFile.buffer)) === "PROTECTED", "arquivo protegido por rótulo é reconhecido");
  is((await code(new TextEncoder().encode("a,b\n1,2\n").buffer as ArrayBuffer)) === "NOT_XLSX", "texto não é xlsx");
  is((await code(new Uint8Array(26 * 1024 * 1024).buffer)) === "TOO_BIG", "arquivo grande demais");
  is((await code(zip([{ name: "x.txt", data: enc.encode("x") }]))) === "NOT_XLSX", "zip sem workbook");

  // --- leitura do SWC ---
  const file = await parseWctFile(workbook([{ name: "SWC-NO STD MOTION Template", cells: sample }]));
  is(file.sheets.length === 1, "uma aba com elementos");
  const p = file.sheets[0];
  is(p.processName === "Linea A" && p.project === "P-100", "nome do processo e projeto");
  is(p.targetCt === null, "takt com fórmula é ignorado");
  is(p.excelMaxCt === 34, "Max Operator CT que o Excel mostrava é lido");
  is(p.operatorCount === 2, `2 operadores (achou ${p.operatorCount})`);
  is(p.titles[0] === "Station A job" && p.titles[1] === "Station B job", "títulos dos operadores");
  is(p.rows.length === 6, `6 elementos (achou ${p.rows.length})`);
  is(p.rows[0].name === "Pick part" && p.rows[0].type === "MANUAL" && near(p.rows[0].seconds, 2) && p.rows[0].station === "1", "linha 1");
  is(p.rows[1].type === "MACHINE" && near(p.rows[1].seconds, 5), "média das leituras (6 e 4 = 5)");
  is(p.rows[2].type === "WALK" && p.rows[2].operator === 0, "caminhada");
  is(p.rows[3].operator === 1 && near(p.rows[3].seconds, 4), "operador 2, média 4");
  is(p.rows[4].name === "Torque" && p.rows[4].type === "MANUAL" && p.rows[4].station === "", "sem tipo vira Manual, sem estação");
  is(p.rows[5].type === "WAIT" && p.rows[5].seconds === 0, "espera sem leitura");
  is(!p.rows.some((r) => r.name.startsWith("Ignored")), "depois de Non-cyclic nada é lido");
  is(JSON.stringify(p.issues.noType) === "[18]", "aviso: linha sem tipo");
  is(JSON.stringify(p.issues.noTime) === "[19]", "aviso: linha sem leitura");
  is(p.issues.excelSkipped.includes(17) && p.issues.excelSkipped.includes(18) && !p.issues.excelSkipped.includes(12), "aviso: linhas que o Excel não soma");

  // takt digitado (sem fórmula) vira CT alvo
  const withTakt = (await parseWctFile(workbook([{ name: "SWC Template", cells: { ...sample, AT6: 45 } }]))).sheets[0];
  is(withTakt.targetCt === 45, "takt digitado vira CT alvo");

  // modelo em branco e abas de exemplo
  const blank = swc({});
  is((await parseWctFile(workbook([{ name: "SWC-NO STD MOTION Template", cells: blank }]))).sheets.length === 0, "modelo em branco não tem elementos");
  const two = await parseWctFile(
    workbook([
      { name: "SWC-NO STD MOTION Template", cells: sample },
      { name: "SWC-NO STD MOTION Example", cells: sample },
    ]),
  );
  is(two.sheets.length === 1 && two.sheets[0].sheetName.endsWith("Template"), "aba Example não é importada");

  // --- do WCT para o cenário ---
  const b = buildFromWct(p, "M1", "Station");
  is(b.error === null && b.operators.length === 2 && b.operators[0].label === "Op 1" && b.operators[1].label === "Op 2", "operadores Op 1 e Op 2");
  is(b.elements.length === 6, "6 elementos");
  const e0 = b.elements[0];
  is(e0.valueCategory === "VA" && e0.activityType === "MANUAL" && e0.machine === "Station 1" && e0.machinePending === true && near(e0.times.M1, 2), "elemento manual: VA, estação provisória, tempo");
  is(b.elements[1].valueCategory === "VA" && b.elements[1].activityType === "MACHINE", "máquina: VA");
  is(b.elements[2].valueCategory === "NVA", "caminhada: NVA");
  is(b.elements[5].valueCategory === "NVA" && Object.keys(b.elements[5].times).length === 0, "espera: NVA, sem tempo");
  is(b.elements[4].machine === undefined && b.elements[4].machinePending === undefined, "sem estação, sem pendência");
  is(JSON.stringify(b.stations) === JSON.stringify(["Station 1", "Station 2"]), "estações provisórias");
  is(b.elements[0].operatorId === b.operators[0].id && b.elements[3].operatorId === b.operators[1].id, "elementos ligados aos operadores");
  is(buildFromWct(p, " ", "Station").error === "NO_MODEL", "modelo obrigatório");
  // junta a operadores que já existem pelo nome
  const merged = buildFromWct(p, "M1", "Station", { operators: [{ id: "e1", label: "Op 1" }] });
  is(merged.operators.length === 1 && merged.operators[0].label === "Op 2" && merged.elements[0].operatorId === "e1", "junta ao Op 1 existente");
  // excesso de operadores
  const many = { ...p, operatorCount: 31 };
  is(buildFromWct(many, "M1", "Station").error === "TOO_MANY_OPERATORS", "mais de 30 operadores");

  // --- estações pendentes ---
  const data: YamazumiData = { modelMode: "SINGLE", models: [{ model: "M1", mixPercent: 100 }], operators: b.operators, elements: b.elements };
  const pend = pendingStations(data, "M1");
  is(pend.length === 2 && pend[0].name === "Station 1" && pend[0].count === 3 && pend[1].count === 2 && near(pend[0].seconds, 3), "lista de estações pendentes (tempo sem máquina)");
  applyStationNames(data, { "Station 1": "Press 7", "Station 2": "  " });
  is(data.elements.filter((e) => e.machine === "Press 7" && !e.machinePending).length === 3, "estação trocada nos três elementos, sem pendência");
  is(data.elements.filter((e) => e.machinePending).length === 2 && pendingStations(data, "M1").length === 1, "estação sem escolha continua pendente");

  console.log(`${ok} ok, ${fail} falha(s)`);
  if (fail) process.exit(1);
}
void main();
