// Testes do layout do fluxograma (src/lib/flow-layout.ts): nós, ligações, linhas paralelas, zoom e ajuste.
import { analyzeFlow } from "../src/lib/flow-engine";
import type { MachineDef, ModelDef, Scenario } from "../src/lib/buffer-engine";
import { MACHINE_H, MACHINE_W, MAX_ZOOM, MIN_ZOOM, boundsOf, buildFlowGraph, clampZoom, edgePath, fitView, modelStyle, zoomAt } from "../src/lib/flow-layout";

let failures = 0;
let passes = 0;
function is(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures++;
    console.log(`FALHOU  ${name}: obtido ${JSON.stringify(got)}, esperado ${JSON.stringify(want)}`);
  } else {
    passes++;
    console.log(`ok      ${name}: ${JSON.stringify(got)}`);
  }
}
function near(name: string, got: number, want: number, tol = 1e-6) {
  if (!Number.isFinite(got) || Math.abs(got - want) > tol) {
    failures++;
    console.log(`FALHOU  ${name}: obtido ${got}, esperado ${want}`);
  } else {
    passes++;
    console.log(`ok      ${name}: ${Math.round(got * 1000) / 1000}`);
  }
}

const model = (id: string, demand: number, extra: Partial<ModelDef> = {}): ModelDef => ({ id, name: id, active: true, kind: "continuo", campaign: 0, demandPerDay: demand, ...extra });
const machine = (id: string, ct: Record<string, number>): MachineDef => ({ id, name: id, oee: 1, setupMin: 0, lotsPerCycle: 1, ct, setupOverrides: {} });
function scenario(models: ModelDef[], machines: MachineDef[], routes: Record<string, string[]>): Scenario {
  const n = Math.max(...Object.values(routes).map((r) => r.length));
  return {
    name: "teste",
    stages: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `E${i}` })),
    buffers: Array.from({ length: n - 1 }, (_, i) => ({ code: String.fromCharCode(65 + i), name: `B${i}` })),
    models,
    machines,
    routes,
    multiples: Object.fromEntries(models.map((m) => [m.id, Array.from({ length: n - 1 }, () => null)])),
    premise: "planilha",
    hoursPerDay: 10,
    maxUtil: 0.85,
  };
}

// 1. M1 compartilhada por X e Y, depois M2 (só X) e M3 (só Y), e M4 final compartilhada.
{
  console.log("\n1. Grafo com máquina compartilhada");
  const ct = { X: 30, Y: 30 };
  const sc = scenario(
    [model("X", 300), model("Y", 300)],
    [machine("M1", ct), machine("M2", ct), machine("M3", ct), machine("M4", ct)],
    { X: ["M1", "M2", "M4"], Y: ["M1", "M3", "M4"] },
  );
  const fa = analyzeFlow(sc);
  const g = buildFlowGraph(sc, fa);
  const machines = g.nodes.filter((n) => n.kind === "machine");
  const buffers = g.nodes.filter((n) => n.kind === "buffer");
  is("4 máquinas", machines.map((n) => n.ref).sort(), ["M1", "M2", "M3", "M4"]);
  is("1 supermercado por fronteira", buffers.map((n) => n.ref).sort(), ["0", "1"]);
  is("M1 atende os dois modelos", machines.find((n) => n.ref === "M1")!.models, ["X", "Y"]);
  is("M2 só X", machines.find((n) => n.ref === "M2")!.models, ["X"]);
  is("colunas por etapa", machines.map((n) => `${n.ref}:${n.col}`).sort(), ["M1:0", "M2:1", "M3:1", "M4:2"]);
  is("máquinas da mesma coluna não se sobrepõem", machines.filter((n) => n.col === 1).every((n, _, arr) => arr.every((o) => o === n || Math.abs(o.y - n.y) >= MACHINE_H)), true);
  is("duas ligações (entra/sai) por buffer do engine", g.edges.length, fa.buffers.length * 2);
  is("toda ligação aponta para nós existentes", g.edges.every((e) => g.nodes.some((n) => n.id === e.from) && g.nodes.some((n) => n.id === e.to)), true);
  const e0 = g.edges.filter((e) => e.from === "m:M1" && e.to === "b:0");
  is("M1 → buffer 0 tem uma linha por modelo", e0.map((e) => e.modelId).sort(), ["X", "Y"]);
  is("linhas paralelas em raias diferentes", e0.map((e) => `${e.lane}/${e.lanes}`).sort(), ["0/2", "1/2"]);
  is("chave do buffer do engine", e0.every((e) => fa.buffers.some((b) => b.key === e.bufferKey)), true);
  is("largura e altura positivas", g.width > 0 && g.height >= MACHINE_H, true);
  is("coluna 0 antes da coluna 2", machines.find((n) => n.ref === "M1")!.x < machines.find((n) => n.ref === "M4")!.x, true);
}

// 2. Modelo inativo não aparece; máquina sem uso some.
{
  console.log("\n2. Modelo inativo");
  const ct = { X: 30, Y: 30 };
  const sc = scenario(
    [model("X", 300), model("Y", 300, { active: false })],
    [machine("M1", ct), machine("M2", ct), machine("M3", ct)],
    { X: ["M1", "M2"], Y: ["M1", "M3"] },
  );
  const g = buildFlowGraph(sc, analyzeFlow(sc));
  is("M3 não aparece", g.nodes.some((n) => n.ref === "M3"), false);
  is("só ligações de X", [...new Set(g.edges.map((e) => e.modelId))], ["X"]);
  is("raia única", g.edges.every((e) => e.lanes === 1 && e.lane === 0), true);
}

// 3. Curva e estilos.
{
  console.log("\n3. Curva, cores e traços");
  const a = { x: 0, y: 0, w: 100, h: 50 };
  const b = { x: 300, y: 100, w: 100, h: 50 };
  const d = edgePath(a, b, 0, 1);
  is("começa no lado direito do primeiro", d.startsWith("M 100 25 C"), true);
  is("termina no lado esquerdo do segundo", d.endsWith("300 125"), true);
  is("raias deslocam a linha", edgePath(a, b, 0, 2) !== edgePath(a, b, 1, 2), true);
  const keys = Array.from({ length: 20 }, (_, i) => {
    const s = modelStyle(i);
    return `${s.color}|${s.dash ?? ""}`;
  });
  is("20 modelos têm estilos todos diferentes", new Set(keys).size, 20);
  is("modelos 0 e 9 têm a mesma cor mas traço diferente", [modelStyle(0).color === modelStyle(9).color, modelStyle(0).dash !== modelStyle(9).dash], [true, true]);
}

// 4. Zoom e ajuste.
{
  console.log("\n4. Zoom e ajuste");
  is("limita o zoom", [clampZoom(0.01), clampZoom(99), clampZoom(1)], [MIN_ZOOM, MAX_ZOOM, 1]);
  const v = zoomAt({ x: 10, y: 20, k: 1 }, 200, 150, 2);
  near("ponto sob o mouse fica parado (x)", (200 - v.x) / v.k, 190);
  near("ponto sob o mouse fica parado (y)", (150 - v.y) / v.k, 130);
  const lim = zoomAt({ x: 0, y: 0, k: MAX_ZOOM }, 50, 50, 3);
  is("zoom no limite não desloca", [lim.k, lim.x, lim.y], [MAX_ZOOM, 0, 0]);
  const box = { x: 100, y: 40, w: 800, h: 400 };
  const f = fitView(box, { w: 1000, h: 600 });
  is("cabe na largura", box.x * f.k + f.x >= 0 && (box.x + box.w) * f.k + f.x <= 1000, true);
  is("cabe na altura", box.y * f.k + f.y >= 0 && (box.y + box.h) * f.k + f.y <= 600, true);
  near("centralizado na horizontal", box.x * f.k + f.x, 1000 - (box.x + box.w) * f.k - f.x);
  is("área vazia não quebra", Object.values(fitView(box, { w: 0, h: 0 })).sort(), [0, 0, 1]);
  is("desenho vazio não quebra", Object.values(fitView({ x: 0, y: 0, w: 0, h: 0 }, { w: 500, h: 300 })).sort(), [0, 0, 1]);
  is("caixa dos nós", boundsOf([{ x: 10, y: 20, w: 5, h: 5 }, { x: 100, y: 0, w: MACHINE_W, h: MACHINE_H }]), { x: 10, y: 0, w: 100 + MACHINE_W - 10, h: MACHINE_H });
  is("sem nós", boundsOf([]), { x: 0, y: 0, w: 0, h: 0 });
}

console.log(`\n${passes} ok, ${failures} falhas`);
if (failures) process.exitCode = 1;
