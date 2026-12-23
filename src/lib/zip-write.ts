// Leitura e regravação de um zip (.xlsx / .xlsm) trocando só algumas partes, sem dependências.
// As demais partes (macros em vbaProject.bin, gráficos, imagens, estilos…) são copiadas byte a byte, ainda comprimidas,
// para o arquivo gerado continuar sendo o modelo original, só com os dados trocados.

export type ZipErrorCode = "PROTECTED" | "BROKEN";
export class ZipError extends Error {
  constructor(public code: ZipErrorCode) {
    super(code);
  }
}

export interface ZipPart {
  name: string;
  /** 0 = armazenado, 8 = deflate */
  method: number;
  crc: number;
  /** tamanho dos bytes comprimidos (`raw`) */
  csize: number;
  usize: number;
  flags: number;
  time: number;
  date: number;
  internal: number;
  external: number;
  /** bytes exatamente como estão no arquivo (comprimidos, se method = 8) */
  raw: Uint8Array;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Partes do zip na ordem do diretório central. */
export function readZipParts(bytes: Uint8Array): ZipPart[] {
  // arquivo do Office protegido por rótulo (contêiner OLE, não zip): não é aberto
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new ZipError("PROTECTED");
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ZipError("BROKEN");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("BROKEN");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new ZipError("BROKEN");
  const dec = new TextDecoder();
  const parts: ZipPart[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw new ZipError("BROKEN");
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const time = dv.getUint16(p + 12, true);
    const date = dv.getUint16(p + 14, true);
    const crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const internal = dv.getUint16(p + 36, true);
    const external = dv.getUint32(p + 38, true);
    const offset = dv.getUint32(p + 42, true);
    if (flags & 1) throw new ZipError("PROTECTED");
    if (method !== 0 && method !== 8) throw new ZipError("BROKEN");
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (offset + 30 > bytes.length || dv.getUint32(offset, true) !== 0x04034b50) throw new ZipError("BROKEN");
    const start = offset + 30 + dv.getUint16(offset + 26, true) + dv.getUint16(offset + 28, true);
    if (start + csize > bytes.length) throw new ZipError("BROKEN");
    parts.push({ name, method, crc, csize, usize, flags, time, date, internal, external, raw: bytes.subarray(start, start + csize) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return parts;
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Conteúdo descomprimido de uma parte. */
export async function partBytes(part: ZipPart): Promise<Uint8Array> {
  if (part.method === 0) return part.raw;
  if (typeof DecompressionStream === "undefined") throw new ZipError("BROKEN");
  return collect(new Blob([part.raw.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
}
export async function partText(part: ZipPart): Promise<string> {
  return new TextDecoder().decode(await partBytes(part));
}

/** Nova parte a partir de bytes; comprime (deflate) quando o ambiente permite, senão guarda sem compressão. */
export async function makePart(name: string, data: Uint8Array, like?: ZipPart): Promise<ZipPart> {
  let method = 0;
  let raw = data;
  if (typeof CompressionStream !== "undefined") {
    raw = await collect(new Blob([data.slice().buffer as ArrayBuffer]).stream().pipeThrough(new CompressionStream("deflate-raw")));
    method = 8;
  }
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  return {
    name,
    method,
    crc: crc32(data),
    csize: raw.length,
    usize: data.length,
    flags: like ? like.flags & ~0x8 : 0x800,
    time: like?.time ?? time,
    date: like?.date ?? date,
    internal: like?.internal ?? 0,
    external: like?.external ?? 0,
    raw,
  };
}
export const textPart = (name: string, text: string, like?: ZipPart) => makePart(name, new TextEncoder().encode(text), like);

/** Monta o zip. As partes já comprimidas entram como estão. */
export function writeZip(parts: ZipPart[]): Uint8Array {
  const enc = new TextEncoder();
  const names = parts.map((p) => enc.encode(p.name));
  let size = 22;
  parts.forEach((p, i) => {
    size += 30 + names[i].length + p.raw.length + 46 + names[i].length;
  });
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  let at = 0;
  const offsets: number[] = [];
  parts.forEach((p, i) => {
    offsets.push(at);
    const flags = p.flags & ~0x8; // tamanhos e CRC já vão no cabeçalho: sem descritor de dados
    dv.setUint32(at, 0x04034b50, true);
    dv.setUint16(at + 4, 20, true);
    dv.setUint16(at + 6, flags, true);
    dv.setUint16(at + 8, p.method, true);
    dv.setUint16(at + 10, p.time, true);
    dv.setUint16(at + 12, p.date, true);
    dv.setUint32(at + 14, p.crc, true);
    dv.setUint32(at + 18, p.csize, true);
    dv.setUint32(at + 22, p.usize, true);
    dv.setUint16(at + 26, names[i].length, true);
    dv.setUint16(at + 28, 0, true);
    out.set(names[i], at + 30);
    out.set(p.raw, at + 30 + names[i].length);
    at += 30 + names[i].length + p.raw.length;
  });
  const cdStart = at;
  parts.forEach((p, i) => {
    dv.setUint32(at, 0x02014b50, true);
    dv.setUint16(at + 4, 20, true);
    dv.setUint16(at + 6, 20, true);
    dv.setUint16(at + 8, p.flags & ~0x8, true);
    dv.setUint16(at + 10, p.method, true);
    dv.setUint16(at + 12, p.time, true);
    dv.setUint16(at + 14, p.date, true);
    dv.setUint32(at + 16, p.crc, true);
    dv.setUint32(at + 20, p.csize, true);
    dv.setUint32(at + 24, p.usize, true);
    dv.setUint16(at + 28, names[i].length, true);
    dv.setUint16(at + 30, 0, true);
    dv.setUint16(at + 32, 0, true);
    dv.setUint16(at + 34, 0, true);
    dv.setUint16(at + 36, p.internal, true);
    dv.setUint32(at + 38, p.external, true);
    dv.setUint32(at + 42, offsets[i], true);
    out.set(names[i], at + 46);
    at += 46 + names[i].length;
  });
  dv.setUint32(at, 0x06054b50, true);
  dv.setUint16(at + 8, parts.length, true);
  dv.setUint16(at + 10, parts.length, true);
  dv.setUint32(at + 12, at - cdStart, true);
  dv.setUint32(at + 16, cdStart, true);
  return out;
}
