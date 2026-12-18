// Análise automática de vídeo (Yamazumi): contrato entre o app e o servidor,
// montagem do pedido para o modelo de visão e leitura/validação da resposta.
// Sem dependências de navegador nem de Node: o app e o servidor usam este arquivo.
import { ACTIVITY_TYPES, VALUE_CATEGORIES, type ActivityType, type ValueCategory } from "./yamazumi-domain";

export const VIDEO_MAX_FRAMES = 80;
export const VIDEO_MAX_FRAME_CHARS = 400_000;
export const VIDEO_MAX_ELEMENTS = 40;
const JPEG_PREFIX = "data:image/jpeg;base64,";

export interface VideoFrame {
  /** instante do quadro no vídeo, em segundos */
  t: number;
  /** imagem JPEG em data URL */
  dataUrl: string;
}

export interface VideoAnalyzeRequest {
  frames: VideoFrame[];
  /** duração total do vídeo, em segundos */
  duration: number;
  language: "en" | "pt";
  /** observação opcional da pessoa (ex.: "operador do lado esquerdo, uma peça por ciclo") */
  hint: string;
  /** nomes de máquinas/estações já cadastrados, para o modelo reaproveitar */
  stations: string[];
}

export interface VideoElement {
  name: string;
  activityType: ActivityType;
  valueCategory: ValueCategory;
  machine: string;
  from: number;
  to: number;
}

export class VideoRequestError extends Error {
  readonly status = 400;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Confere o corpo recebido pelo servidor; lança VideoRequestError com a mensagem para o usuário. */
export function validateVideoRequest(body: unknown): VideoAnalyzeRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const frames = b.frames;
  if (!Array.isArray(frames) || frames.length < 2) throw new VideoRequestError("Send at least 2 video frames.");
  if (frames.length > VIDEO_MAX_FRAMES) throw new VideoRequestError(`Send at most ${VIDEO_MAX_FRAMES} video frames.`);
  const out: VideoFrame[] = frames.map((f, i) => {
    const o = (f ?? {}) as Record<string, unknown>;
    const t = num(o.t);
    const url = typeof o.dataUrl === "string" ? o.dataUrl : "";
    if (!(t >= 0) || !url.startsWith(JPEG_PREFIX) || url.length > VIDEO_MAX_FRAME_CHARS) throw new VideoRequestError(`Frame ${i + 1} is not valid.`);
    if (!/^[A-Za-z0-9+/=]+$/.test(url.slice(JPEG_PREFIX.length))) throw new VideoRequestError(`Frame ${i + 1} is not valid.`);
    return { t: round1(t), dataUrl: url };
  });
  const duration = num(b.duration);
  if (!(duration > 0)) throw new VideoRequestError("The video duration is missing.");
  const stations = Array.isArray(b.stations) ? b.stations.filter((s): s is string => typeof s === "string").map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 40) : [];
  return {
    frames: out,
    duration,
    language: b.language === "pt" ? "pt" : "en",
    hint: typeof b.hint === "string" ? b.hint.trim().slice(0, 500) : "",
    stations,
  };
}

const SYSTEM_PROMPT = `You are an industrial engineer doing a time study (standard work / Work Combination Table) from a shop-floor video.
You receive frames sampled from one video, each preceded by its time stamp in seconds. Follow the operator shown in the frames.

Your job: list the work elements of ONE complete work cycle of the operator, in order, with start and end times in video seconds.
- If the video shows several cycles, describe only one complete cycle (the clearest one) and use its times.
- Each element is a short verb phrase (for example "Assemble part on bench fixture", "Walk bench to station A", "Load part and start station A").
- activityType is one of: MANUAL (operator working with hands: assemble, load, unload, handle, inspect), MACHINE (a machine cycling by itself while the operator is doing something else), WALK (operator moving between places), WAIT (operator idle waiting for something).
- valueCategory is one of: VA (changes the product: assembly, fastening), NNVA (needed but adds no value: loading/unloading a machine, inspection, handling), NVA (waste: walking, waiting, searching).
- machine is the machine or station where the element happens, or "" when it happens at the bench or nowhere in particular. Reuse a name from the known stations list when it matches; otherwise name it from what is visible (a label or sign) or leave it empty.
- Operator time and machine time are separate elements. When the operator loads/unloads a machine and starts it, write the hands-on part as a MANUAL element (loading, starting) and, right after it in the list, a MACHINE element for the automatic run of that same station (same machine name, from = the end of the manual element). The operator's next element (walking, the next task) starts at that same moment, because the machine runs in parallel. If the video shows how long the automatic run takes (the operator comes back, the cycle finishes, a door or light changes), use that duration as "to"; if it is not visible, set "to" equal to "from" (zero length) so the user fills the time in. Never guess a machine run time.
- The operator's own elements (everything that is not MACHINE) must follow each other without overlapping, and "from"/"to" must come from the time stamps (interpolate between frames; precision of about 1-2 s is expected).
- Do not describe or identify people, only the work. Ignore faces and clothing.
- Never invent elements that are not visible. If the footage does not allow a full cycle, list what is visible.
Answer with JSON only, no text around it, in this exact shape:
{"elements":[{"name":"...","activityType":"MANUAL","valueCategory":"VA","machine":"","from":0.0,"to":0.0}]}`;

interface ChatPart {
  type: "text" | "image_url";
  text?: string;
  image_url?: { url: string; detail: "low" };
}
export interface ChatMessage {
  role: "system" | "user";
  content: string | ChatPart[];
}

/** Mensagens no formato "chat completions" (Azure OpenAI e compatíveis) com os quadros e seus tempos. */
export function buildVideoMessages(req: VideoAnalyzeRequest): ChatMessage[] {
  const intro = [
    `Video duration: ${round1(req.duration)} s. ${req.frames.length} frames follow, each after its time stamp.`,
    req.stations.length ? `Known machines/stations: ${req.stations.join("; ")}.` : "",
    req.hint ? `Note from the user: ${req.hint}` : "",
    `Write element names in ${req.language === "pt" ? "Brazilian Portuguese" : "English"}.`,
  ]
    .filter(Boolean)
    .join("\n");
  const parts: ChatPart[] = [{ type: "text", text: intro }];
  for (const f of req.frames) {
    parts.push({ type: "text", text: `t = ${f.t} s` });
    parts.push({ type: "image_url", image_url: { url: f.dataUrl, detail: "low" } });
  }
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: parts },
  ];
}

function jsonText(raw: string): string {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const s = (fence ? fence[1] : raw).trim();
  const a = s.indexOf("{");
  const z = s.lastIndexOf("}");
  return a >= 0 && z > a ? s.slice(a, z + 1) : s;
}

/** Lê a resposta do modelo: valida tipos, limita aos tempos do vídeo, ordena e tira sobreposição. */
export function parseVideoElements(raw: string, duration: number): VideoElement[] {
  let data: unknown;
  try {
    data = JSON.parse(jsonText(raw));
  } catch {
    throw new VideoRequestError("The analysis answer could not be read.");
  }
  const list = (data as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(list)) throw new VideoRequestError("The analysis answer could not be read.");
  const els: VideoElement[] = [];
  for (const x of list.slice(0, VIDEO_MAX_ELEMENTS)) {
    const o = (x ?? {}) as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 120) : "";
    let from = num(o.from);
    let to = num(o.to);
    const t = String(o.activityType ?? "").toUpperCase();
    // A rodada automática da máquina pode ter duração 0 (tempo não visível no vídeo): a pessoa preenche depois.
    const isMachine = t === "MACHINE";
    if (!name || !(from >= 0) || !(isMachine ? to >= from : to > from)) continue;
    from = Math.min(from, duration);
    to = Math.min(to, duration);
    if (!isMachine && to - from < 0.5) continue;
    const c = String(o.valueCategory ?? "").toUpperCase();
    els.push({
      name,
      activityType: (ACTIVITY_TYPES as readonly string[]).includes(t) ? (t as ActivityType) : "MANUAL",
      valueCategory: (VALUE_CATEGORIES as readonly string[]).includes(c) ? (c as ValueCategory) : "NNVA",
      machine: typeof o.machine === "string" ? o.machine.trim().slice(0, 60) : "",
      from: round1(from),
      to: round1(to),
    });
  }
  if (!els.length) throw new VideoRequestError("No work elements were found in the video.");
  els.sort((a, b) => a.from - b.from);
  // Sem sobreposição entre os elementos do operador (a máquina roda em paralelo e fica de fora):
  // o início de cada um nunca fica antes do fim do anterior.
  let prevEnd = 0;
  for (let i = 0; i < els.length; i++) {
    if (els[i].activityType === "MACHINE") continue;
    if (els[i].from < prevEnd) els[i] = { ...els[i], from: prevEnd };
    prevEnd = els[i].to;
  }
  return els.filter((e) => e.activityType === "MACHINE" || e.to - e.from >= 0.5);
}
