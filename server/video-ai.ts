// Análise de vídeo do Yamazumi: recebe quadros do navegador, pede ao modelo de
// visão (Azure OpenAI da empresa) os elementos de trabalho de um ciclo e devolve
// a lista já validada. Nada é gravado: os quadros existem só durante o pedido.
import { config } from "./config";
import {
  VideoRequestError,
  buildVideoMessages,
  parseVideoElements,
  validateVideoRequest,
  type VideoElement,
} from "../src/lib/yamazumi-video-ai";

export class NotConfigured extends Error {
  readonly status = 501;
}
export class UpstreamError extends Error {
  readonly status = 502;
}
export class TooManyRequests extends Error {
  readonly status = 429;
}

type VideoAiConfig = typeof config.videoAi;
type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export const videoAiConfigured = (c: VideoAiConfig = config.videoAi) => Boolean(c.endpoint && c.key && (c.model || c.deployment));

/** URL, headers and body for the configured provider (gateway in OpenAI format, or Azure OpenAI). */
function providerRequest(cfg: VideoAiConfig, messages: unknown): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  if (cfg.model) {
    // OpenAI-compatible gateway. GPT-5-class models reject `temperature` and
    // `max_tokens`, and spend part of `max_completion_tokens` on reasoning.
    return {
      url: `${cfg.endpoint}/chat/completions`,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
      body: { model: cfg.model, messages, max_completion_tokens: 16000, response_format: { type: "json_object" } },
    };
  }
  return {
    url: `${cfg.endpoint}/openai/deployments/${encodeURIComponent(cfg.deployment)}/chat/completions?api-version=${encodeURIComponent(cfg.apiVersion)}`,
    headers: { "Content-Type": "application/json", "api-key": cfg.key },
    body: { messages, temperature: 0.1, max_tokens: 3000, response_format: { type: "json_object" } },
  };
}

// Limite simples por pessoa (memória do processo): protege o custo do serviço.
const RATE_WINDOW_MS = 60 * 60_000;
const RATE_MAX = 10;
const calls = new Map<string, number[]>();
export function checkRate(user: string, now = Date.now()) {
  const recent = (calls.get(user) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) throw new TooManyRequests(`Video analysis limit reached (${RATE_MAX} per hour). Try again later.`);
  recent.push(now);
  calls.set(user, recent);
}

export async function analyzeVideo(
  body: unknown,
  cfg: VideoAiConfig = config.videoAi,
  fetchFn: FetchFn = fetch as unknown as FetchFn,
): Promise<{ elements: VideoElement[] }> {
  if (!videoAiConfigured(cfg)) throw new NotConfigured("Video analysis is not set up on the server.");
  const req = validateVideoRequest(body);
  const call = providerRequest(cfg, buildVideoMessages(req));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 180_000);
  let text: string;
  try {
    const res = await fetchFn(call.url, {
      method: "POST",
      headers: call.headers,
      body: JSON.stringify(call.body),
      signal: ctl.signal,
    });
    text = await res.text();
    if (!res.ok) {
      console.error("[video-ai] provider answered", res.status);
      throw new UpstreamError("The analysis service did not answer. Try again, or ask IT.");
    }
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    console.error("[video-ai] provider call failed:", (e as Error).name);
    throw new UpstreamError("The analysis service could not be reached. Try again, or ask IT.");
  } finally {
    clearTimeout(timer);
  }
  let content = "";
  try {
    content = String((JSON.parse(text) as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]?.message?.content ?? "");
  } catch {
    throw new UpstreamError("The analysis service answered in an unexpected format.");
  }
  try {
    return { elements: parseVideoElements(content, req.duration) };
  } catch (e) {
    if (e instanceof VideoRequestError) throw new UpstreamError(e.message);
    throw e;
  }
}

export { VideoRequestError };
