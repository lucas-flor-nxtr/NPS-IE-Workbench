// Estudos iniciais da planta 89 (Porto Alegre): célula da Jaqueta e célula do Gear (SD092).
// Só dados de entrada: todos os resultados (buffers, caixas, campanha) são calculados pelo motor do app.
import type { MachineDef, Scenario } from "./buffer-engine";
import { JACKET } from "./buffer-engine";

export const PLANT_89 = "89";

// Chaves fixas: permitem saber se o estudo já existe e não criar de novo.
export const JAQUETA_KEY = "jaqueta-v3";
export const GEAR_KEY = "gear-sd092";

// ---------- Jaqueta ----------
// Parte da planilha v3 (JACKET) e aplica o que a célula tem hoje: SD217 com OEE 90%, e o F1H passando
// pela SD224B (CT 52 s) em vez da SD220. Demanda por dia: a da tela real (1281 / 400 / 450 / 150 / 150).
// As horas por dia não foram informadas: 20,4 h reproduzem as cargas por máquina vistas na tela
// (MF281 86%, SD217 97%, SD76 42%, SD81 12%, SD239 10%). Confira em Parameters.
export const JAQUETA_HOURS_PER_DAY = 20.4;
export function jaquetaScenario(): Scenario {
  const sc = structuredClone(JACKET);
  sc.name = "Célula da jaqueta";
  const demand: Record<string, number> = { m281: 1281, m358: 400, m363ro: 450, m363rt: 150, mf1h: 150 };
  sc.hoursPerDay = JAQUETA_HOURS_PER_DAY;
  sc.models = sc.models.map((m) => ({ ...m, demandPerDay: demand[m.id] ?? null }));
  sc.machines = sc.machines
    .filter((k) => k.id !== "sd220")
    .map((k): MachineDef => (k.id === "sd217" ? { ...k, oee: 0.9 } : k));
  sc.machines.splice(7, 0, { id: "sd224b", name: "SD224B", oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: { mf1h: 52 }, setupOverrides: {} });
  sc.routes.mf1h = ["sd239", "sd75", "sd224b", "mfsh"];
  return sc;
}

// ---------- Gear (SD092) ----------
// Entradas do "Buffer Simulator SD092": a SD092 faz o 281 e o F1H (CT 32 s, OEE 95%, troca de 5 min);
// cada modelo tem a sua montagem final (281: CT 42 s, OEE 90%; F1H: CT 50 s, OEE 85%).
// Campanha de F1H: 1.000 peças. O Excel não traz demanda por dia nem horas da linha: aqui a montagem
// do 281 consome no ritmo pleno (a mesma premissa do Excel) e a linha trabalha 22,5 h/dia.
export const GEAR_HOURS_PER_DAY = 22.5;
export const GEAR_CAMPAIGN_QTY = 1000;
export function gearScenario(): Scenario {
  // Capacidade da montagem final do 281 em peças/dia, com uma casa decimal para baixo: acima disso
  // a montagem seria declarada sem capacidade para a demanda.
  const demand281 = Math.floor(((3600 * 0.9) / 42) * GEAR_HOURS_PER_DAY * 10) / 10;
  return {
    name: "Gear SD092",
    stages: [
      { id: "s0", name: "SD092" },
      { id: "s1", name: "Montagem final" },
    ],
    buffers: [{ code: "A", name: "Antes montagem final" }],
    models: [
      { id: "m281", name: "281", active: true, kind: "continuo", campaign: 0, demandPerDay: demand281 },
      { id: "mf1h", name: "F1H", active: true, kind: "campanha", campaign: 0, demandPerDay: null },
    ],
    machines: [
      { id: "sd092", name: "SD092", oee: 0.95, setupMin: 5, lotsPerCycle: 1, ct: { m281: 32, mf1h: 32 }, setupOverrides: {} },
      { id: "ma281", name: "Montagem final 281", oee: 0.9, setupMin: 0, lotsPerCycle: 1, ct: { m281: 42 }, setupOverrides: {} },
      { id: "maf1h", name: "Montagem final F1H", oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: { mf1h: 50 }, setupOverrides: {} },
    ],
    routes: { m281: ["sd092", "ma281"], mf1h: ["sd092", "maf1h"] },
    multiples: { m281: [null], mf1h: [null] },
    premise: "planilha",
    hoursPerDay: GEAR_HOURS_PER_DAY,
    maxUtil: 1,
    campaignModel: "mf1h",
    campaignQty: GEAR_CAMPAIGN_QTY,
  };
}

// ---------- identificação dos estudos ----------
export const JAQUETA_META = {
  celula: "Jaqueta",
  descricao: "Célula da jaqueta (planilha v3 do Jacket Buffer Simulator), com a SD224B no F1H e a SD217 com OEE de 90%.",
  anotacoes:
    "Demanda por dia da tela real: 281 1281, 358 400, 363 RO 450, 363 RT 150, F1H 150. As horas por dia (20,4 h) são uma estimativa que reproduz as cargas por máquina da tela (MF281 86%, SD217 97%); confira o valor real em Parameters.",
};
export const GEAR_META = {
  celula: "Gear SD092",
  descricao: "Buffer do 281 enquanto a SD092 roda uma campanha de F1H. Entradas do Buffer Simulator SD092.",
  anotacoes:
    "Entradas do Excel: CT SD092 32 s, montagem 281 42 s, montagem F1H 50 s, OEE 95% / 90% / 85%, troca de 5 min, campanha de 1.000 pç de F1H. " +
    "O Excel não traz demanda por dia nem horas da linha: a demanda do 281 é a capacidade da montagem (a mesma premissa do Excel, que a mantém consumindo no ritmo pleno) e a linha trabalha 22,5 h/dia. " +
    "O F1H não tem demanda diária informada, por isso a análise de regime mostra dado faltando; a campanha está na aba Campanha. O fator de segurança de 10% do Excel não existe no app.",
};

// ---------- cadastros (Master data) da planta 89 ----------
export interface SeedDictItem {
  kind: "celula" | "modelo" | "maquina";
  name: string;
  parent?: string;
  oee?: number;
  changeoverMin?: number;
}
export function plant89Dictionary(): SeedDictItem[] {
  const j = jaquetaScenario();
  const g = gearScenario();
  const items: SeedDictItem[] = [
    { kind: "celula", name: JAQUETA_META.celula },
    { kind: "celula", name: GEAR_META.celula },
    ...j.models.map((m): SeedDictItem => ({ kind: "modelo", name: m.name })),
    ...j.machines.map((k): SeedDictItem => ({ kind: "maquina", name: k.name, parent: JAQUETA_META.celula, oee: k.oee, changeoverMin: k.setupMin })),
    ...g.machines.map((k): SeedDictItem => ({ kind: "maquina", name: k.name, parent: GEAR_META.celula, oee: k.oee, changeoverMin: k.setupMin })),
  ];
  // Modelos do Gear que a Jaqueta ainda não tem (o 281 e o F1H já estão lá).
  for (const m of g.models) if (!items.some((i) => i.kind === "modelo" && i.name === m.name)) items.push({ kind: "modelo", name: m.name });
  return items;
}
