// Recomendações determinísticas a partir do motor físico (flow-engine). Sem regras específicas de processo.
import { fmt0, fmtH, fmtPct, type Recommendation, type Scenario } from "./buffer-engine";
import { analyzeFlow, type FlowAnalysis } from "./flow-engine";

const join = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);

export function recommendFlow(sc: Scenario, fa: FlowAnalysis): Recommendation[] {
  const recs: Recommendation[] = [];
  const name = (id: string) => sc.models.find((m) => m.id === id)?.name ?? id;
  const H = fa.hoursPerDay;

  if (fa.missingDemand.length)
    recs.push({
      id: "sem-demanda",
      priority: "alta",
      target: { kind: "sistema" },
      title: "Falta demanda diária",
      why: `Sem demanda, ${join(fa.missingDemand.map(name))} fica fora do cálculo e seus buffers não são dimensionados.`,
      actions: ["Informe a demanda diária na aba Famílias."],
    });

  for (const p of Object.values(fa.machines)) {
    if (p.status === "dados")
      recs.push({
        id: `dados-${p.id}`,
        priority: "alta",
        target: { kind: "machine", id: p.id },
        title: `Falta tempo de ciclo na ${p.name}`,
        why: `${join(p.missing.map(name))} passa pela ${p.name} sem CT informado.`,
        actions: ["Informe o CT na aba Máquinas e CT."],
      });
    if (p.status === "inviavel") {
      const why = p.cyclic
        ? `A ${p.name} precisa de ${fmtH(p.loadH)}/dia de produção (${fmtPct(p.util)} das ${fmtH(H)}) e não sobra tempo para as trocas de ${fmt0(p.setupPerCycleMin)} min por rodada.`
        : `A ${p.name} precisa de ${fmtH(p.loadH)}/dia para a demanda, mas tem ${fmtH(H)}${p.extraAvailH > 0 ? ` + ${fmtH(p.extraAvailH)} extras` : ""}. Faltam ${fmt0(p.deficitPcsDay)} pcs/dia.`;
      recs.push({
        id: `inviavel-${p.id}`,
        priority: "alta",
        target: { kind: "machine", id: p.id },
        title: `${p.name} não atende a demanda`,
        why: `${why} Faltam ${fmtH(p.extraNeededH)}/dia. Os buffers das famílias que passam por ela não são dimensionados até isso ser resolvido.`,
        actions: [
          ...(p.cyclic
            ? ["Reduza o tempo de troca (SMED) ou mova famílias para outra máquina."]
            : [`Se a máquina puder rodar em pausas (almoço, café, janta), informe as horas extras disponíveis na aba Máquinas e CT: são necessárias pelo menos ${fmtH(p.extraNeededH + p.extraAvailH)}/dia.`]),
          "Revise CT e OEE com a produção, ou reduza a carga da máquina.",
        ],
      });
    }
    if (p.status === "extra")
      recs.push({
        id: `extra-${p.id}`,
        priority: "media",
        target: { kind: "machine", id: p.id },
        title: `${p.name} depende de ${fmtH(p.extraUsedH)}/dia fora do horário da linha`,
        why: `A carga é ${fmtH(p.loadH)}/dia para ${fmtH(H)} de linha. Ela fecha a demanda rodando nas pausas (de ${fmtH(p.extraAvailH)} disponíveis), formando ${fmt0(Object.values(p.breakPcs).reduce((a, b) => a + b, 0))} pcs/dia de estoque que já estão nos buffers antes e depois dela.`,
        actions: ["Garanta operador e material nas pausas; sem isso, a demanda não é atendida."],
      });
    if (p.status === "ok" && !p.cyclic && p.util > 0.9)
      recs.push({
        id: `folga-${p.id}`,
        priority: p.util >= 0.98 ? "alta" : "baixa",
        target: { kind: "machine", id: p.id },
        title: p.util >= 0.98 ? `Sem folga na ${p.name}` : `Pouca folga na ${p.name}`,
        why: `Carga de ${fmtPct(p.util)} das horas da linha. Qualquer perda acima do OEE informado vira falta.`,
        actions: ["Confirme o OEE real e acompanhe as paradas desta máquina."],
      });
  }

  if (fa.fixedTooShort && fa.fixedCycleH != null)
    recs.push({
      id: "regra-troca",
      priority: "alta",
      target: fa.driver.kind === "setup" ? { kind: "machine", id: fa.driver.machineId } : { kind: "sistema" },
      title: `Trocar a cada ${fmtH(fa.fixedCycleH)} não cabe`,
      why: `Com as trocas e a folga atuais, o menor intervalo possível é ${fmtH(fa.cycleH)}. O cálculo usou ${fmtH(fa.cycleH)}.`,
      actions: ["Reduza o tempo de troca (SMED) na máquina que define o ciclo ou aumente o intervalo da regra."],
    });

  if (fa.driver.kind === "setup") {
    const id = fa.driver.machineId;
    const p = fa.machines[id];
    const half = analyzeFlow(sc, { setupFactor: { [id]: 0.5 } });
    recs.push({
      id: `ciclo-${id}`,
      priority: "media",
      target: { kind: "machine", id },
      title: `A ${p.name} define o ciclo de ${fmtH(fa.cycleH)}`,
      why: `Com ${fmtPct(p.util)} de carga, a folga da ${p.name} só paga as trocas de uma rodada (${fmt0(p.setupPerCycleMin)} min) a cada ${fmtH(fa.cycleH)}. Os lotes de todas as famílias com troca são a demanda desse intervalo.`,
      actions: [
        half.feasible && half.cycleH < fa.cycleH - 1e-6
          ? `Reduzir as trocas da ${p.name} pela metade baixaria o ciclo para ${fmtH(half.cycleH)} e a capacidade total de supermercado de ${fmt0(fa.totals.capacityPcs)} para ${fmt0(half.totals.capacityPcs)} pcs.`
          : `Reduzir as trocas da ${p.name} é a alavanca para encurtar o ciclo.`,
      ],
    });
  }
  for (const f of fa.forcedLots)
    recs.push({
      id: `forcado-${f.modelId}-${f.machineId}`,
      priority: "baixa",
      target: { kind: "machine", id: f.machineId },
      title: `${name(f.modelId)} é contínuo, mas roda em lotes na ${fa.machines[f.machineId].name}`,
      why: `A ${fa.machines[f.machineId].name} troca entre famílias, então o ${name(f.modelId)} sai em lotes de ${fmt0(fa.lots[f.modelId] ?? 0)} pcs.`,
      actions: ["Para rodar contínuo, dedique uma estação ou máquina a ele."],
    });
  const order = { alta: 0, media: 1, baixa: 2 } as const;
  return recs.sort((a, b) => order[a.priority] - order[b.priority]);
}
