// Análise de vídeo: pedido, leitura da resposta e chamada ao provedor, tudo com um
// provedor simulado (nenhuma chamada de rede de verdade, nenhuma imagem real).
import { analyzeVideo, checkRate, NotConfigured, TooManyRequests, UpstreamError } from "../server/video-ai";
import { VideoRequestError, buildVideoMessages, parseVideoElements, validateVideoRequest } from "../src/lib/yamazumi-video-ai";
import { frameTimes } from "../src/lib/video-frames";

let ok = 0, fail = 0;
const check = (cond: boolean, msg: string, extra?: unknown) => {
  if (cond) ok++;
  else { fail++; console.log("FALHA", msg, extra ?? ""); }
};
const rejects = async (fn: () => Promise<unknown> | unknown, cls: new (...a: never[]) => Error, msg: string) => {
  try { await fn(); fail++; console.log("FALHA (não lançou)", msg); } catch (e) { check(e instanceof cls, msg, (e as Error).message); }
};

const PX = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const frames = [0, 2, 4, 6].map((t) => ({ t, dataUrl: PX }));
const body = { frames, duration: 8, language: "pt", hint: "  um operador  ", stations: ["SD77A", " ", "SD77B", 5] };
const cfg = { endpoint: "https://ia.example.invalid", key: "k-teste", model: "", deployment: "visao", apiVersion: "2024-10-21" };
const ANSWER = JSON.stringify({
  elements: [
    { name: "Andar até a SD77A", activityType: "walk", valueCategory: "nva", machine: "", from: 3, to: 6 },
    { name: "Montar peça", activityType: "MANUAL", valueCategory: "VA", machine: "Bancada", from: 0, to: 3.2 },
    { name: "Sem tempo", activityType: "MANUAL", valueCategory: "VA", machine: "", from: 7, to: 7.1 },
    { name: "Tipo inválido", activityType: "XYZ", valueCategory: "ABC", machine: "SD77A", from: 6, to: 9.5 },
  ],
});

async function main() {
  // validação do pedido
  const req = validateVideoRequest(body);
  check(req.frames.length === 4 && req.language === "pt" && req.hint === "um operador", "pedido válido", req);
  check(req.stations.length === 2 && req.stations[0] === "SD77A", "estações filtradas", req.stations);
  await rejects(() => validateVideoRequest({ ...body, frames: [frames[0]] }), VideoRequestError, "poucos quadros");
  await rejects(() => validateVideoRequest({ ...body, frames: [...frames, { t: 1, dataUrl: "https://x.invalid/a.jpg" }] }), VideoRequestError, "quadro que não é data URL");
  await rejects(() => validateVideoRequest({ ...body, duration: 0 }), VideoRequestError, "sem duração");
  await rejects(() => validateVideoRequest({ ...body, frames: Array.from({ length: 81 }, (_, i) => ({ t: i, dataUrl: PX })) }), VideoRequestError, "quadros demais");

  // mensagens para o modelo
  const msgs = buildVideoMessages(req);
  const parts = msgs[1].content as { type: string; text?: string }[];
  check(msgs[0].role === "system" && parts.filter((p) => p.type === "image_url").length === 4, "uma imagem por quadro");
  check(parts.some((p) => p.text === "t = 4 s") && String(parts[0].text).includes("Brazilian Portuguese") && String(parts[0].text).includes("SD77A; SD77B"), "tempos, idioma e estações no pedido");

  // leitura da resposta
  const els = parseVideoElements("```json\n" + ANSWER + "\n```", 8);
  check(els.length === 3 && els[0].name === "Montar peça" && els[1].activityType === "WALK" && els[1].valueCategory === "NVA", "ordena e normaliza", els);
  check(els[2].activityType === "MANUAL" && els[2].valueCategory === "NNVA" && els[2].to === 8, "tipo inválido vira padrão e tempo limitado ao vídeo", els[2]);
  check(els[1].from >= els[0].to && els[2].from >= els[1].to, "sem sobreposição", els);
  // tempo do operador e tempo de máquina separados: a máquina roda em paralelo e pode ter duração 0
  const withMachine = parseVideoElements(
    JSON.stringify({
      elements: [
        { name: "Carregar e acionar SD77B", activityType: "MANUAL", valueCategory: "NNVA", machine: "SD77B", from: 2, to: 6 },
        { name: "Ciclo automático SD77B", activityType: "MACHINE", valueCategory: "VA", machine: "SD77B", from: 6, to: 6 },
        { name: "Andar até a SD77A", activityType: "WALK", valueCategory: "NVA", machine: "", from: 6, to: 8 },
      ],
    }),
    10,
  );
  check(withMachine.length === 3 && withMachine[1].activityType === "MACHINE" && withMachine[1].to === withMachine[1].from, "máquina com duração 0 é mantida", withMachine);
  check(withMachine[2].from === 6 && withMachine[2].name === "Andar até a SD77A", "próximo elemento do operador começa junto com a máquina", withMachine[2]);
  const machineRun = parseVideoElements(
    JSON.stringify({ elements: [{ name: "Operar", activityType: "MANUAL", valueCategory: "NNVA", machine: "A", from: 0, to: 4 }, { name: "Ciclo", activityType: "MACHINE", valueCategory: "VA", machine: "A", from: 4, to: 24 }, { name: "Montar", activityType: "MANUAL", valueCategory: "VA", machine: "", from: 4, to: 9 }] }),
    30,
  );
  check(machineRun[1].to - machineRun[1].from === 20 && machineRun[2].from === 4, "máquina com tempo visível não empurra o operador", machineRun);
  check(buildVideoMessages(req)[0].content.toString().includes("MACHINE element for the automatic run"), "prompt pede a separação operador x máquina");
  await rejects(() => parseVideoElements("sem json", 8), VideoRequestError, "resposta ilegível");
  await rejects(() => parseVideoElements('{"elements":[]}', 8), VideoRequestError, "sem elementos");

  // chamada ao provedor simulado
  let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
  const good = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    seen = { url, headers: init.headers, body: init.body };
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: ANSWER } }] }) };
  };
  const res = await analyzeVideo(body, cfg, good as never);
  check(res.elements.length === 3, "provedor simulado devolve elementos", res);
  check(seen !== null && (seen as { url: string }).url === "https://ia.example.invalid/openai/deployments/visao/chat/completions?api-version=2024-10-21", "URL do provedor", seen);
  check(seen !== null && (seen as { headers: Record<string, string> }).headers["api-key"] === "k-teste", "chave só no cabeçalho");
  check(seen !== null && !(seen as { body: string }).body.includes("k-teste"), "chave fora do corpo");
  await rejects(() => analyzeVideo(body, { ...cfg, key: "" }, good as never), NotConfigured, "sem configuração");

  // modo AI Gateway da empresa (formato OpenAI)
  const gw = { ...cfg, endpoint: "https://gateway.example.invalid/v1", model: "gpt-5.4-mini", deployment: "" };
  const resGw = await analyzeVideo(body, gw, good as never);
  check(resGw.elements.length === 3, "gateway devolve elementos");
  const sg = seen as unknown as { url: string; headers: Record<string, string>; body: string };
  const sentGw = JSON.parse(sg.body) as Record<string, unknown>;
  check(sg.url === "https://gateway.example.invalid/v1/chat/completions", "URL do gateway", sg.url);
  check(sg.headers.Authorization === "Bearer k-teste" && !("api-key" in sg.headers), "gateway usa Bearer");
  check(sentGw.model === "gpt-5.4-mini" && sentGw.max_completion_tokens === 16000, "modelo e limite de tokens no corpo");
  check(!("temperature" in sentGw) && !("max_tokens" in sentGw), "sem parâmetros que o GPT-5 recusa");
  check(!sg.body.includes("k-teste"), "chave fora do corpo (gateway)");
  await rejects(() => analyzeVideo({ frames: [] }, cfg, good as never), VideoRequestError, "pedido inválido");
  await rejects(() => analyzeVideo(body, cfg, (async () => ({ ok: false, status: 500, text: async () => "boom" })) as never), UpstreamError, "provedor com erro");
  await rejects(() => analyzeVideo(body, cfg, (async () => { throw new Error("rede"); }) as never), UpstreamError, "provedor fora do ar");
  await rejects(() => analyzeVideo(body, cfg, (async () => ({ ok: true, status: 200, text: async () => "<html>" })) as never), UpstreamError, "resposta fora do formato");
  await rejects(() => analyzeVideo(body, cfg, (async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "ok" } }] }) })) as never), UpstreamError, "conteúdo ilegível");

  // limite por pessoa
  for (let i = 0; i < 10; i++) checkRate("a@x.com", 1000 + i);
  await rejects(() => checkRate("a@x.com", 2000), TooManyRequests, "limite por hora");
  checkRate("a@x.com", 1000 + 61 * 60_000);
  checkRate("b@x.com", 2000);
  ok += 2;

  // quadros no navegador: espaçamento
  const t = frameTimes(156, 60, 2);
  check(t[0] === 0 && t.length <= 60 && t.length >= 55 && t[1] - t[0] >= 2.5, "instantes dos quadros", t.length);
  check(frameTimes(10, 60, 2).length === 5 && frameTimes(0).length === 0, "vídeo curto e vazio");

  console.log(`${ok} verificações ok, ${fail} falha(s).`);
  if (fail) process.exit(1);
}
void main();
