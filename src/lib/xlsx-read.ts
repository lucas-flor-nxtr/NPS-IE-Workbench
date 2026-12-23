// Leitor mínimo de planilhas .xlsx / .xlsm, sem dependências: usa só o que o navegador já tem (DecompressionStream).
// Lê só valores e a existência de fórmulas; nunca executa nada (macros ficam intactas no arquivo e são ignoradas).
// Um .xlsx é um zip de arquivos XML. Lemos apenas workbook.xml, as relações, as strings compartilhadas e as abas.

export type XlsxErrorCode = "PROTECTED" | "NOT_XLSX" | "TOO_BIG" | "BROKEN";
export class XlsxError extends Error {
  constructor(public code: XlsxErrorCode) {
    super(code);
  }
}

export interface XCell {
  /** texto ou número já lido; null quando a célula está vazia */
  value: string | number | null;
  /** a célula tem fórmula (o valor guardado pode ser um resultado calculado) */
  formula: boolean;
}
export interface XSheet {
  name: string;
  /** linha (1..) → coluna (1..) → célula */
  rows: Map<number, Map<number, XCell>>;
  maxRow: number;
}
export interface XWorkbook {
  sheetNames: string[];
  loadSheet(name: string): Promise<XSheet>;
}

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_ENTRY_BYTES = 80 * 1024 * 1024;

// ---------- zip ----------
interface ZipEntry {
  name: string;
  method: number;
  csize: number;
  usize: number;
  offset: number;
}

function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError("BROKEN");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new XlsxError("BROKEN"); // zip64: não é o caso de planilhas de trabalho
  const out = new Map<string, ZipEntry>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw new XlsxError("BROKEN");
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    if (flags & 1) throw new XlsxError("PROTECTED"); // entrada criptografada
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    out.set(name, { name, method, csize, usize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflate(raw: Uint8Array, limit: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") throw new XlsxError("BROKEN");
  const body = new Blob([raw.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      void reader.cancel();
      throw new XlsxError("TOO_BIG");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function entryBytes(bytes: Uint8Array, e: ZipEntry): Promise<Uint8Array> {
  if (e.usize > MAX_ENTRY_BYTES) throw new XlsxError("TOO_BIG");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (e.offset + 30 > bytes.length || dv.getUint32(e.offset, true) !== 0x04034b50) throw new XlsxError("BROKEN");
  const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
  if (start + e.csize > bytes.length) throw new XlsxError("BROKEN");
  const raw = bytes.subarray(start, start + e.csize);
  if (e.method === 0) return raw;
  if (e.method === 8) return inflate(raw, MAX_ENTRY_BYTES);
  throw new XlsxError("BROKEN");
}

// ---------- XML (o OOXML de planilhas é regular; um leitor simples basta e não resolve entidades externas) ----------
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g: string) => {
    if (g[0] === "#") {
      const code = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENT[g.toLowerCase()] ?? m;
  });
function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = unescapeXml(m[2]);
  return out;
}
const textOf = (xml: string) => {
  let s = "";
  for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) s += unescapeXml(m[1]);
  return s;
};

export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function colLetters(n: number): string {
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) out.push(m[1] ? textOf(m[1]) : "");
  return out;
}

function parseSheet(name: string, xml: string, shared: string[]): XSheet {
  const rows = new Map<number, Map<number, XCell>>();
  let maxRow = 0;
  for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const a = attrs(m[1]);
    const ref = /^([A-Za-z]{1,3})(\d{1,7})$/.exec(a.r ?? "");
    if (!ref) continue;
    const col = colIndex(ref[1]);
    const row = Number(ref[2]);
    const inner = m[2] ?? "";
    const formula = /<f[\s>/]/.test(inner);
    let value: string | number | null = null;
    const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
    if (a.t === "inlineStr") {
      const is = /<is>([\s\S]*?)<\/is>/.exec(inner);
      value = is ? textOf(is[1]) : null;
    } else if (v) {
      const raw = unescapeXml(v[1]);
      if (a.t === "s") value = shared[Number(raw)] ?? null;
      else if (a.t === "str") value = raw;
      else if (a.t === "b" || a.t === "e") value = null;
      else {
        const n = Number(raw);
        value = raw.trim() !== "" && Number.isFinite(n) ? n : null;
      }
    }
    if (value === null && !formula) continue;
    let r = rows.get(row);
    if (!r) rows.set(row, (r = new Map()));
    r.set(col, { value, formula });
    if (row > maxRow) maxRow = row;
  }
  return { name, rows, maxRow };
}

/** Texto do arquivo: confere se é um zip de planilha e devolve as abas (carregadas só quando pedidas). */
export async function readWorkbook(buf: ArrayBuffer): Promise<XWorkbook> {
  if (buf.byteLength > MAX_FILE_BYTES) throw new XlsxError("TOO_BIG");
  const bytes = new Uint8Array(buf);
  // Arquivo do Office protegido por rótulo de confidencialidade (criptografado): contêiner OLE, não um zip.
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new XlsxError("PROTECTED");
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new XlsxError("NOT_XLSX");
  const dir = readZipDirectory(bytes);
  const text = async (path: string) => {
    const e = dir.get(path);
    return e ? new TextDecoder().decode(await entryBytes(bytes, e)) : null;
  };
  const wbXml = await text("xl/workbook.xml");
  if (!wbXml) throw new XlsxError("NOT_XLSX");
  const relsXml = (await text("xl/_rels/workbook.xml.rels")) ?? "";
  const targets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\s([^>]*?)\/?>/g)) {
    const a = attrs(m[1]);
    if (a.Id && a.Target) targets.set(a.Id, a.Target.startsWith("/") ? a.Target.slice(1) : `xl/${a.Target}`);
  }
  const sheets: { name: string; path: string }[] = [];
  for (const m of wbXml.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const a = attrs(m[1]);
    const path = targets.get(a["r:id"] ?? "");
    if (a.name && path) sheets.push({ name: a.name, path });
  }
  if (!sheets.length) throw new XlsxError("NOT_XLSX");
  let shared: string[] | null = null;
  return {
    sheetNames: sheets.map((s) => s.name),
    async loadSheet(name) {
      const s = sheets.find((x) => x.name === name);
      const e = s && dir.get(s.path);
      if (!s || !e) throw new XlsxError("BROKEN");
      if (!shared) {
        const ss = await text("xl/sharedStrings.xml");
        shared = ss ? parseSharedStrings(ss) : [];
      }
      return parseSheet(s.name, new TextDecoder().decode(await entryBytes(bytes, e)), shared);
    },
  };
}

/** Leitura de uma célula em texto limpo ("" quando vazia). */
export function cellText(sheet: XSheet, row: number, col: number): string {
  const v = sheet.rows.get(row)?.get(col)?.value;
  return v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim();
}
export function cellNumber(sheet: XSheet, row: number, col: number): number | null {
  const v = sheet.rows.get(row)?.get(col)?.value;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
