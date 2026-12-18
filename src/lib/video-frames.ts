// Tira quadros do vídeo escolhido, no próprio navegador (vídeo local, em memória).
// Usa um <video> escondido para não mexer no player que a pessoa está vendo.
import type { VideoFrame } from "./yamazumi-video-ai";

export interface ExtractOptions {
  maxFrames?: number;
  /** menor intervalo entre quadros, em segundos */
  minStep?: number;
  width?: number;
  quality?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

function seekTo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The video did not respond while reading frames.")), 8000);
    v.addEventListener(
      "seeked",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    v.currentTime = t;
  });
}

/** Instantes (s) dos quadros: espaçados igualmente, no máximo `maxFrames`, no mínimo `minStep` entre eles. */
export function frameTimes(duration: number, maxFrames = 60, minStep = 2): number[] {
  if (!(duration > 0)) return [];
  const step = Math.max(minStep, duration / maxFrames);
  const out: number[] = [];
  for (let t = 0; t < duration - 0.2; t += step) out.push(Math.round(t * 10) / 10);
  return out;
}

/** `grab` copia o quadro atual do vídeo para uma imagem JPEG (feito na tela, com um buffer escondido marcado como não-desenho). */
export type FrameGrabber = (video: HTMLVideoElement, width: number, height: number, quality: number) => string | null;

export async function extractFrames(src: string, grab: FrameGrabber, opts: ExtractOptions = {}): Promise<{ frames: VideoFrame[]; duration: number }> {
  const { maxFrames = 60, minStep = 2, width = 512, quality = 0.65, onProgress, signal } = opts;
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  v.playsInline = true;
  v.src = src;
  await new Promise<void>((resolve, reject) => {
    v.addEventListener("loadeddata", () => resolve(), { once: true });
    v.addEventListener("error", () => reject(new Error("This video file could not be opened.")), { once: true });
  });
  const duration = v.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("This video file could not be opened.");
  const times = frameTimes(duration, maxFrames, minStep);
  const h = Math.max(1, Math.round((width * (v.videoHeight || 9)) / (v.videoWidth || 16)));
  const frames: VideoFrame[] = [];
  for (const t of times) {
    if (signal?.aborted) throw new Error("Cancelled.");
    await seekTo(v, t);
    const dataUrl = grab(v, width, h, quality);
    if (!dataUrl) throw new Error("The browser could not read video frames.");
    frames.push({ t, dataUrl });
    onProgress?.(frames.length, times.length);
  }
  v.removeAttribute("src");
  v.load();
  return { frames, duration };
}
