// Testes de regressão do motor de buffers. Valores esperados calculados à mão (ver comentários).
// Executar: bundle com esbuild e rodar com node (ver tests/README.md).
import { analyzeFlow, type FlowAnalysis } from "../src/lib/flow-engine";
import { campaignBuffers, campaignCurve, machineCurve, planCampaign } from "../src/lib/flow-campaign";
import type { MachineDef, ModelDef, Scenario } from "../src/lib/buffer-engine";

let failures = 0;
let passes = 0;
function near(name: string, got: number | null | undefined, want: number, tol = 0.6) {
  if (got == null || !Number.isFinite(got) || Math.abs(got - want) > tol) {
    failures++;
    console.log(`FALHOU  ${name}: obtido ${got}, esperado ${want} ± ${tol}`);
  } else {
    passes++;
    console.log(`ok      ${name}: ${Math.round(got * 100) / 100}`);
  }
}
function is(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures++;
    console.log(`FALHOU  ${name}: obtido ${JSON.stringify(got)}, esperado ${JSON.stringify(want)}`);
  } else {
    passes++;
    console.log(`ok      ${name}: ${JSON.stringify(got)}`);
  }
}

const model = (id: string, demand: number, extra: Partial<ModelDef> = {}): ModelDef => ({
  id, name: id, active: true, kind: "continuo", campaign: 0, demandPerDay: demand, ...extra,
});
const machine = (id: string, ct: Record<string, number>, extra: Partial<MachineDef> = {}): MachineDef => ({
  id, name: id, oee: 1, setupMin: 0, lotsPerCycle: 1, ct, setupOverrides: {}, ...extra,
});
function scenario(models: ModelDef[], machines: MachineDef[], routes: Record<string, string[]>, mult: Record<string, (number | null)[]> = {}, H = 10): Scenario {
  const n = Math.max(...Object.values(routes).map((r) => r.length));
  return {
    name: "teste",
    stages: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `E${i}` })),
    buffers: Array.from({ length: n - 1 }, (_, i) => ({ code: String.fromCharCode(65 + i), name: `B${i}` })),
    models,
    machines,
    routes,
    multiples: Object.fromEntries(models.map((m) => [m.id, mult[m.id] ?? Array.from({ length: n - 1 }, () => null)])),
    premise: "planilha",
    hoursPerDay: H,
    maxUtil: 0.85,
  };
}
const buf = (fa: FlowAnalysis, key: string) => fa.buffers.find((b) => b.key === key)!;

// Nenhuma máquina pode produzir acima da capacidade em nenhum instante.
function checkCapacity(name: string, sc: Scenario, fa: FlowAnalysis) {
  let worst = 0;
  for (const p of Object.values(fa.machines)) {
    const k = sc.machines.find((x) => x.id === p.id)!;
    const ts = new Set<number>();
    for (const s of p.segs) {
      ts.add(s.start + 1e-7);
      ts.add((s.start + s.end) / 2);
    }
    for (const t of ts) {
      let use = 0;
      for (const s of p.segs) if (t >= s.start && t < s.end) use += (s.rate * (k.ct[s.model] ?? 0)) / (3600 * k.oee);
      worst = Math.max(worst, use);
    }
  }
  if (worst > 1 + 1e-6) {
    failures++;
    console.log(`FALHOU  ${name}: uso do recurso ${worst}`);
  } else {
    passes++;
    console.log(`ok      ${name}: uso máximo do recurso ${Math.round(worst * 1000) / 10}%`);
  }
}

// 1. Linha dedicada sem trocas: tudo contínuo no ritmo da demanda → buffer zero, sem rajadas.
{
  console.log("\n1. Linha dedicada contínua");
  const sc = scenario([model("X", 400)], [machine("M1", { X: 36 }), machine("M2", { X: 72 })], { X: ["M1", "M2"] });
  const fa = analyzeFlow(sc);
  is("viável", fa.feasible, true);
  is("sem ciclo de troca", fa.cycleH, 0);
  near("buffer máximo", buf(fa, "X|0").maxPcs, 0, 0.01);
  near("estoque inicial", buf(fa, "X|0").startPcs, 0, 0.01);
  checkCapacity("capacidade", sc, fa);
}

// 2. Máquina compartilhada com troca alimentando máquinas dedicadas.
// d = 20/h por modelo, taxa 100/h, 2 trocas de 30 min. Ciclo T: 0,4T + 1 = T → T = 1,667 h; lote 33,33.
// X: sobe 80/h por 0,333 h → máx. 26,67; estoque inicial 0. Y (produzido depois): inicial 16,67, máx. 26,67.
// Supermercado: soma simultânea 36,67 (e não 53,33 = soma dos picos).
{
  console.log("\n2. Máquina compartilhada com troca → dedicadas");
  const sc = scenario(
    [model("X", 200), model("Y", 200)],
    [machine("S", { X: 36, Y: 36 }, { setupMin: 30 }), machine("DX", { X: 72 }), machine("DY", { Y: 72 })],
    { X: ["S", "DX"], Y: ["S", "DY"] },
  );
  const fa = analyzeFlow(sc);
  near("ciclo (h)", fa.cycleH, 1.6667, 0.001);
  near("lote X", fa.lots.X, 33.33, 0.05);
  near("buffer X máximo", buf(fa, "X|0").maxPcs, 26.67);
  near("buffer Y máximo", buf(fa, "Y|0").maxPcs, 26.67);
  near("supermercado simultâneo", fa.supermarkets[0].simultaneousPcs, 36.67);
  near("soma dos picos", fa.supermarkets[0].sumOfPeaks, 53.33);
  near("estoque inicial total", buf(fa, "X|0").startPcs + buf(fa, "Y|0").startPcs, 16.67);
  checkCapacity("capacidade", sc, fa);
}

// 3. Lote mínimo de campanha: X exige 100 pcs → ciclo = 100 ÷ 20 = 5 h; lote 100; buffer X = 100 × (1 − 20/100) = 80.
{
  console.log("\n3. Campanha com lote mínimo");
  const sc = scenario(
    [model("X", 200, { kind: "campanha", campaign: 100 }), model("Y", 200)],
    [machine("S", { X: 36, Y: 36 }, { setupMin: 30 }), machine("DX", { X: 72 }), machine("DY", { Y: 72 })],
    { X: ["S", "DX"], Y: ["S", "DY"] },
  );
  const fa = analyzeFlow(sc);
  // Lote mínimo antigo é ignorado: S usa o menor intervalo que a folga permite.
  // Carga 4 h de 10 → folga 60%; trocas 1 h por rodada → T = 1 ÷ 0,6 = 1,667 h; lote X = 33,3.
  near("intervalo da S (h)", fa.machines.S.cycleH, 1.6667, 0.001);
  is("definido pela troca", fa.driver.kind, "setup");
  near("lote X", fa.lots.X, 33.33, 0.01);
  near("buffer X (lote × (1 − 20/100))", buf(fa, "X|0").maxPcs, 26.67);
  // Horas extras numa máquina com troca: roda 5 h nas pausas → mais folga, lote menor.
  const sc2 = { ...sc, machines: sc.machines.map((k) => (k.id === "S" ? { ...k, extraHours: 5 } : k)) };
  const fb = analyzeFlow(sc2);
  is("máquina com troca usa as pausas", fb.machines.S.status, "extra");
  near("intervalo menor com pausas (h)", fb.machines.S.cycleH, 1.3636, 0.001);
  near("peças feitas nas pausas (X)", fb.machines.S.breakPcs.X, 66.67, 0.01);
}

// 4. Estações com recurso comum. 2 estações, CT 36 s. X (40/h) sozinho numa estação, contínuo: usa 40%.
// Y e Z (10/h cada, troca 15 min) na outra: 60/h livres → (20T)/60 + 0,5 = T → T = 0,75 h.
// A estação contínua continua produzindo durante as trocas da outra.
{
  console.log("\n4. Estações compartilhando o recurso");
  const sc = scenario(
    [model("X", 400), model("Y", 100), model("Z", 100)],
    [machine("R", { X: 36, Y: 36, Z: 36 }, { setupMin: 15, stations: 2 }), machine("D", { X: 36, Y: 36, Z: 36 })],
    { X: ["R", "D"], Y: ["R", "D"], Z: ["R", "D"] },
  );
  const fa = analyzeFlow(sc);
  const r = fa.machines.R;
  is("distribuição das estações", r.stationPlans.map((s) => s.models.slice().sort()), [["X"], ["Y", "Z"]]);
  near("ciclo (h)", fa.cycleH, 0.75, 0.001);
  is("X contínuo", buf(fa, "X|0").inMode, "continuo");
  near("buffer X", buf(fa, "X|0").maxPcs, 0, 0.01);
  checkCapacity("capacidade com estações", sc, fa);
}

// 5. Uma estação produzindo sozinha usa o recurso inteiro; duas alternam peça a peça.
// 2 estações, lotes X|Y numa, Z|W na outra; checamos só o limite do recurso.
{
  console.log("\n5. Duas estações em lote alternando");
  const sc = scenario(
    [model("X", 150), model("Y", 150), model("Z", 150), model("W", 150)],
    [machine("R", { X: 24, Y: 22, Z: 22, W: 24 }, { setupMin: 30, stations: 2, oee: 0.85 }), machine("D", { X: 30, Y: 30, Z: 30, W: 30 }, { oee: 0.9 })],
    { X: ["R", "D"], Y: ["R", "D"], Z: ["R", "D"], W: ["R", "D"] },
  );
  const fa = analyzeFlow(sc);
  is("viável", fa.feasible, true);
  checkCapacity("capacidade com estações em lote", sc, fa);
}

// 6. Falta de capacidade. M2 faz 50/h, demanda 600/dia em 10 h = 60/h → carga 12 h.
// Sem horas extras: inviável, falta 100 pcs/dia, faltam 2 h/dia; nenhum buffer é inflado.
// Com 3 h extras configuradas: usa 2 h; 100 pcs/dia nas pausas entram nos buffers antes e depois.
{
  console.log("\n6. Capacidade insuficiente");
  const base = () =>
    scenario([model("X", 600)], [machine("M1", { X: 36 }), machine("M2", { X: 72 }), machine("M3", { X: 36 })], { X: ["M1", "M2", "M3"] });
  const sc = base();
  const fa = analyzeFlow(sc);
  is("inviável", fa.feasible, false);
  is("status M2", fa.machines.M2.status, "inviavel");
  near("déficit (pcs/dia)", fa.machines.M2.deficitPcsDay, 100, 0.01);
  near("horas que faltam", fa.machines.M2.extraNeededH, 2, 0.001);
  is("buffers não dimensionados", fa.buffers.map((b) => b.status), ["inviavel", "inviavel"]);
  const sc2 = base();
  sc2.machines[1].extraHours = 3;
  const fb = analyzeFlow(sc2);
  is("viável com pausas", fb.feasible, true);
  near("horas extras usadas", fb.machines.M2.extraUsedH, 2, 0.001);
  near("buffer depois (pausas)", buf(fb, "X|1").maxPcs, 100, 0.01);
  near("buffer antes (pausas)", buf(fb, "X|0").maxPcs, 100, 0.01);
  const sc3 = base();
  sc3.machines[1].extraHours = 1;
  const fc = analyzeFlow(sc3);
  is("1 h extra não basta", fc.machines.M2.status, "inviavel");
  near("ainda faltam (h)", fc.machines.M2.extraNeededH, 1, 0.001);
}

// 7. Máquina com troca sem folga: carga ≥ horas da linha → inviável.
{
  console.log("\n7. Troca sem folga");
  const sc = scenario([model("X", 500), model("Y", 500)], [machine("S", { X: 36, Y: 36 }, { setupMin: 10 }), machine("D", { X: 10, Y: 10 })], { X: ["S", "D"], Y: ["S", "D"] });
  const fa = analyzeFlow(sc);
  is("status", fa.machines.S.status, "inviavel");
  near("horas que faltam (uma rodada/dia)", fa.machines.S.extraNeededH, 20 / 60, 0.001);
}

// 8. Contenedores: buffer X do caso 2 (26,67) com 10 pcs/contenedor → 30 pcs, 3 contenedores.
{
  console.log("\n8. Arredondamento a contenedores");
  const sc = scenario(
    [model("X", 200), model("Y", 200)],
    [machine("S", { X: 36, Y: 36 }, { setupMin: 30 }), machine("DX", { X: 72 }), machine("DY", { Y: 72 })],
    { X: ["S", "DX"], Y: ["S", "DY"] },
    { X: [10], Y: [10] },
  );
  const fa = analyzeFlow(sc);
  is("capacidade X", buf(fa, "X|0").capacityPcs, 30);
  is("contenedores X", buf(fa, "X|0").containers, 3);
  // O total do supermercado é a soma por modelo (X 3 + Y 3); o máximo simultâneo (5) fica só como referência.
  is("contenedores do supermercado (soma por modelo)", fa.supermarkets[0].containers, 6);
  is("contenedores simultâneos (referência)", fa.supermarkets[0].simultaneousContainers, 5);
}

// 9. Upstream em lote e downstream em lote (duas máquinas com troca em sequência) – trajetórias.
{
  console.log("\n9. Lote → lote");
  const sc = scenario(
    [model("X", 200), model("Y", 200)],
    [machine("S1", { X: 36, Y: 36 }, { setupMin: 30 }), machine("S2", { X: 36, Y: 36 }, { setupMin: 15 })],
    { X: ["S1", "S2"], Y: ["S1", "S2"] },
  );
  const fa = analyzeFlow(sc);
  near("ciclo (h)", fa.cycleH, 1.6667, 0.001);
  const x = buf(fa, "X|0");
  // Lotes iguais nas duas máquinas e mesma taxa: com a melhor defasagem, o buffer não passa de um lote.
  // Sem sincronia de sequência: pior caso = oscilação da anterior + oscilação da seguinte.
  near("buffer X = soma das oscilações", x.maxPcs, x.swingIn + x.swingOut, 0.01);
  is("buffer X ≤ 2 lotes", x.maxPcs <= 2 * (fa.lots.X ?? 0) + 0.5, true);
  checkCapacity("capacidade", sc, fa);
}

// ---- regra de troca e segurança ----
{
  const JK = scenario(
    [model("X", 300), model("Y", 300)],
    [machine("S1", { X: 36, Y: 36 }, { setupMin: 30 }), machine("S2", { X: 36, Y: 36 })],
    { X: ["S1", "S2"], Y: ["S1", "S2"] },
  );
  const base = analyzeFlow(JK);
  const fixed = analyzeFlow({ ...JK, fixedCycleH: base.setupCycleH * 2 });
  is("regra de troca maior que o mínimo é respeitada", fixed.cycleH > 0 && Math.abs(fixed.cycleH - base.setupCycleH * 2) < 1e-6 && fixed.driver.kind === "fixo", true);
  const short = analyzeFlow({ ...JK, fixedCycleH: 0.01 });
  is("regra curta demais é sinalizada e não usada", short.fixedTooShort && Math.abs(short.cycleH - base.cycleH) < 1e-6, true);
  const safe = analyzeFlow({ ...JK, safetyH: 2 });
  const b0 = base.buffers.find((b) => b.status === "ok");
  const b1 = safe.buffers.find((b) => b.key === b0?.key);
  is("segurança soma demanda × horas", !!b0 && !!b1 && Math.abs(b1.maxPcs - b0.maxPcs - b0.demandRate * 2) < 1e-6, true);
}

// ---- campanha puxada pela montagem final ----
// A (50/h) → F (100/h). Campanha de 600 X. F leva 6 h; A é mais lenta, então o buffer precisa de
// 600 × (1 − 50/100) = 300 pcs antes de F começar; A começa 6 h antes de F (300 ÷ 50).
// Y divide a A com X (troca 30 min): enquanto A faz a campanha, Y precisa de estoque antecipado.
{
  console.log("\n10. Campanha");
  const sc = scenario(
    [model("X", 100), model("Y", 100)],
    [machine("A", { X: 72, Y: 72 }, { setupMin: 30 }), machine("F", { X: 36, Y: 36 })],
    { X: ["A", "F"], Y: ["A", "F"] },
    { X: [50], Y: [50] },
  );
  const fa = analyzeFlow(sc);
  const c = planCampaign(sc, fa, "X", 600);
  near("estoque de partida antes de F", c.steps[1].preStockPcs, 300, 0.01);
  is("gatilho em caixas", c.triggerBoxes, 6);
  near("A começa a produzir (h antes do fim)", -c.steps[0].runStart, 12, 0.01);
  // A dedicada: 0,5 + 12 + 0,5 = 13 h × 10 pcs/h de Y = 130 → 3 caixas
  near("Y antecipado (pcs)", c.steps[0].others[0].pcs, 150, 0.01);
  is("Y antecipado (caixas)", c.steps[0].others[0].boxes, 3);
  is("prazo maior que a própria campanha", c.leadH > 13, true);
  const w = analyzeFlow({ ...sc, demandUnit: "semana", daysPerWeek: 5, models: sc.models.map((m) => ({ ...m, demandPerDay: 500 })) });
  near("demanda semanal convertida", w.demandRate.X, 10, 0.001);

  console.log("\n11. Curvas");
  const mc = machineCurve(sc, fa, "A", "troca");
  is("curva de troca: 5 pontos, hoje no 1º", [mc.points.length, mc.points[0].today], [5, true]);
  is("a curva é em peças, sem arredondar a caixas", [mc.unit, mc.points[0].value, mc.points[0].boxes != null], ["pcs", Math.round(fa.supermarkets.reduce((a, s) => a + s.sumOfPeaks, 0)), true]);
  const cb = campaignBuffers(sc, fa, c, "X");
  is("campanha: o buffer de X antes de F precisa do pico da campanha", cb.some((r) => r.isCampaignModel && r.needPcs === 300), true);
  is("campanha: Y antecipado aparece no buffer da A", cb.some((r) => !r.isCampaignModel && r.modelId === "Y" && r.needPcs === 150), true);
  is("campanha: o que passa do dimensionado nunca é negativo", cb.every((r) => r.extraPcs >= 0 && Math.abs(r.extraPcs - Math.max(0, r.needPcs - r.sizedPcs)) < 1e-9), true);
  is("troca menor nunca aumenta o supermercado",mc.points.every((p, i) => i === 0 || p.value == null || mc.points[i - 1].value == null || p.value <= mc.points[i - 1].value!), true);
  const ct = machineCurve(sc, fa, "A", "ct");
  is("CT +20% na A deixa sem capacidade ou maior", ct.points[4].value == null || ct.points[4].value >= (ct.points[2].value ?? 0), true);
  const cc = campaignCurve(sc, fa, "X", 600);
  near("curva da campanha: prazo hoje = plano", cc.points[3].leadH, Math.round(c.leadH * 10) / 10, 0.01);
  is("rótulo da troca em minutos reais", [mc.points[0].label, mc.points[2].label, mc.points[2].pct], ["30 min", "15 min", "−50%"]);
  is("rótulo do CT em segundos reais", [ct.points[2].label, ct.points[1].label.replace(",", ".")], ["72 s", "64.8 s"]);
  is("campanha maior pede mais prazo", cc.points[6].leadH == null || cc.points[6].leadH > cc.points[3].leadH!, true);
}

{
  console.log("\n12. Máquina a 100% sem troca é viável (sem folga)");
  const sc = scenario([model("X", 100)], [machine("A", { X: 360 })], { X: ["A", "A"] });
  const fa = analyzeFlow(sc);
  is("100% contínua não é inviável", fa.feasible, true);
}

console.log(`\n${passes} verificações ok, ${failures} falha(s).`);
if (failures) process.exit(1);
