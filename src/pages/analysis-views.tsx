import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmt0, fmt1, fmtH, fmtPct, plural, type Scenario } from "@/lib/buffer-engine";
import type { FlowAnalysis } from "@/lib/flow-engine";
import { campaignBuffers, campaignCurve, machineCurve, planCampaign, whatIf } from "@/lib/flow-campaign";

const C1 = "var(--chart-1)";
const C2 = "var(--chart-2)";
const C3 = "var(--chart-3)";
const C4 = "var(--chart-4, #9ca3af)";
const MUTED = "var(--muted-foreground)";
const tip = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 } };

function ChartCard({
  title,
  question,
  children,
  summary,
  note,
  height = 256,
}: {
  title: string;
  question: string;
  children: React.ReactNode;
  summary: string;
  note?: string;
  height?: number;
}) {
  return (
    <figure className="space-y-2 rounded-lg border p-3">
      <figcaption>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{question}</p>
      </figcaption>
      <div style={{ height }} role="img" aria-label={summary}>
        {children}
      </div>
      <p className="text-xs font-medium">{summary}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </figure>
  );
}

const COMP_LABELS = ["Lotes da máquina anterior", "Lotes da máquina seguinte", "Pausas", "Segurança"] as const;
const COMP_PHRASE: Record<(typeof COMP_LABELS)[number], string> = {
  "Lotes da máquina anterior": "lotes da máquina anterior",
  "Lotes da máquina seguinte": "lotes da máquina seguinte",
  Pausas: "pausas",
  Segurança: "segurança",
};

export function AnalysisPanel({ sc, fa }: { sc: Scenario; fa: FlowAnalysis }) {
  const H = fa.hoursPerDay;
  const wi = useMemo(() => whatIf(sc, fa), [sc, fa]);
  const used = Object.values(fa.machines).filter((p) => p.members.length);
  const load = used.map((p) => ({
    name: p.name,
    Produção: +p.loadH.toFixed(2),
    Troca: +p.setupLossH.toFixed(2),
    Folga: +Math.max(0, H + p.extraAvailH - p.loadH - p.setupLossH).toFixed(2),
  }));
  const busiest = used.reduce((a, b) => (b.util > a.util ? b : a), used[0]);
  const comp = fa.supermarkets.map((s) => {
    const list = fa.buffers.filter((b) => b.boundary === s.boundary && b.status === "ok");
    const sum = (f: (b: (typeof list)[number]) => number) => Math.round(list.reduce((a, b) => a + f(b), 0));
    const code = sc.buffers[s.boundary]?.code ?? String(s.boundary);
    const bname = sc.buffers[s.boundary]?.name?.trim();
    return {
      name: bname ? `${code} · ${bname}` : code,
      "Lotes da máquina anterior": sum((b) => b.swingIn),
      "Lotes da máquina seguinte": sum((b) => b.swingOut),
      Pausas: sum((b) => b.breakPcs),
      Segurança: sum((b) => b.safetyPcs),
    };
  });
  const compTotal = (c: (typeof comp)[number]) => COMP_LABELS.reduce((a, k) => a + c[k], 0);
  const biggest = comp.reduce((a, b) => (compTotal(b) > compTotal(a) ? b : a), comp[0]);
  const biggestMain = biggest ? COMP_LABELS.reduce((a, k) => (biggest[k] > biggest[a] ? k : a), COMP_LABELS[0]) : COMP_LABELS[0];
  const top = wi.opportunities.slice(0, 8).map((o) => ({ name: `${o.name} · ${o.action}`, Peças: Math.round(o.savedPcs), boxes: o.saved }));
  const topBoxes = top[0] && Number.isFinite(top[0].boxes) && top[0].boxes > 0 ? ` (${plural(top[0].boxes, "caixa", "caixas")})` : "";

  return (
    <div className="space-y-3">
      {!fa.feasible && (
        <p role="status" className="rounded-lg border border-amber-600/30 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Há máquina sem capacidade para a demanda. As simulações de caixas só valem depois de resolver isso (horas extras, CT ou demanda).
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="Carga por máquina (h/dia)"
          question="Onde está o gargalo e quem tem folga?"
          height={Math.max(256, load.length * 26 + 70)}
          summary={busiest ? `Maior carga: ${busiest.name}, ${fmtPct(busiest.util)} (${fmtH(busiest.loadH)} de ${fmtH(H)} por dia). Linha tracejada = ${fmtH(H)} da linha.` : "Sem máquinas com demanda."}
          note="O tempo de troca é calculado no intervalo mínimo da máquina e usa toda a folga dela; por isso a barra fecha na linha tracejada. A folga real de uma máquina com troca é a que sobra depois da produção."
        >
          <ResponsiveContainer>
            <BarChart data={load} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fill: MUTED }} />
              <YAxis type="category" dataKey="name" width={90} interval={0} tick={{ fontSize: 11, fill: MUTED }} />
              <Tooltip {...tip} formatter={(v) => fmtH(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine x={H} stroke={MUTED} strokeDasharray="4 4" />
              <Bar dataKey="Produção" stackId="a" fill={C3} />
              <Bar dataKey="Troca" stackId="a" fill={C1} />
              <Bar dataKey="Folga" stackId="a" fill={C4} fillOpacity={0.35} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="O que forma cada buffer (pcs)"
          question="O tamanho vem dos lotes (troca e CT), das pausas ou da segurança?"
          summary={comp.length && biggest ? `Maior buffer: ${biggest.name}, ${fmt0(compTotal(biggest))} pcs, principalmente de ${COMP_PHRASE[biggestMain]}.` : "Sem buffers calculados."}
          note="Lotes grandes vêm de pouca folga ou troca longa na máquina. Pausas são peças de máquinas que rodam nas paradas (horas extras). A segurança vem da cobertura informada nos parâmetros."
        >
          <ResponsiveContainer>
            <BarChart data={comp} margin={{ right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" interval={0} tick={{ fontSize: 11, fill: MUTED }} tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)} />
              <YAxis tick={{ fontSize: 11, fill: MUTED }} />
              <Tooltip {...tip} formatter={(v) => `${fmt0(Number(v))} pcs`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="Lotes da máquina anterior" stackId="a" fill={C3} />
              <Bar dataKey="Lotes da máquina seguinte" stackId="a" fill={C2} />
              <Bar dataKey="Pausas" stackId="a" fill={C1} />
              <Bar dataKey="Segurança" stackId="a" fill={C4} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <MachineImpact sc={sc} fa={fa} />

        <ChartCard
          title="Onde atacar primeiro (peças economizadas)"
          question="Troca −50% ou CT −10%, uma máquina por vez. As caixas aparecem ao passar o mouse."
          height={top.length ? Math.max(160, top.length * 34 + 50) : 60}
          summary={top.length ? `Maior ganho: ${top[0].name}, −${fmt0(top[0].Peças)} pcs${topBoxes}.` : "Nenhuma melhoria isolada reduz o estoque com os dados atuais."}
          note="Só aparecem as máquinas em que a melhoria reduz o estoque. Máquinas que não definem o ciclo, ou que não têm troca, quase não mudam o resultado."
        >
          {top.length ? (
            <ResponsiveContainer>
              <BarChart data={top} layout="vertical" margin={{ left: 8, right: 40 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
                <YAxis type="category" dataKey="name" width={170} interval={0} tick={{ fontSize: 11, fill: MUTED }} />
                <Tooltip
                  {...tip}
                  formatter={(v, _n, item) => {
                    const bx = (item as { payload?: { boxes?: number } } | undefined)?.payload?.boxes;
                    return `${fmt0(Number(v))} pcs${bx != null && Number.isFinite(bx) && bx > 0 ? ` (${plural(bx, "caixa", "caixas")})` : ""}`;
                  }}
                />
                <Bar dataKey="Peças" fill={C2}>
                  <LabelList dataKey="Peças" position="right" style={{ fontSize: 11, fill: "var(--foreground)" }} formatter={(v: unknown) => fmt0(Number(v))} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : null}
        </ChartCard>
      </div>
    </div>
  );
}

export function CampaignPanel({ sc, fa, onChange }: { sc: Scenario; fa: FlowAnalysis; onChange?: (model: string | null, qty: number | null) => void }) {
  const routed = sc.models.filter((m) => m.active && (sc.routes[m.id] ?? []).some(Boolean));
  const savedModel = routed.some((m) => m.id === sc.campaignModel) ? sc.campaignModel! : "";
  const [modelId, setModelIdState] = useState(savedModel || (routed[0]?.id ?? ""));
  const [qty, setQtyState] = useState(sc.campaignQty && sc.campaignQty > 0 ? sc.campaignQty : 600);
  // a última campanha simulada fica salva no estudo
  const setModelId = (id: string) => {
    setModelIdState(id);
    onChange?.(id || null, qty || null);
  };
  const setQty = (q: number) => {
    setQtyState(q);
    onChange?.(modelId || null, q || null);
  };
  const plan = useMemo(() => (modelId ? planCampaign(sc, fa, modelId, qty) : null), [sc, fa, modelId, qty]);
  const rows = useMemo(() => (plan && plan.steps.length ? campaignBuffers(sc, fa, plan, modelId) : []), [sc, fa, plan, modelId]);
  const name = (id: string) => sc.models.find((m) => m.id === id)?.name ?? id;
  const H = fa.hoursPerDay;

  const span = plan && plan.steps.length ? Math.max(1e-6, plan.leadH) : 1;
  const W = 760;
  const L = 110;
  const x = (t: number) => L + ((t + span) / span) * (W - L - 10);
  const rowH = 30;

  const lastStep = plan ? plan.steps[plan.steps.length - 1] : undefined;
  const qtyText = (boxes: number | null, pcs: number) => (boxes != null ? `${plural(boxes, "caixa", "caixas")} (${fmt0(pcs)} pcs)` : `${fmt0(pcs)} pcs`);
  const short = rows.filter((r) => r.extraPcs > 0.5);
  const shortBoxes = short.every((r) => r.extraBoxes != null) ? short.reduce((a, r) => a + (r.extraBoxes ?? 0), 0) : null;
  const shortPcs = short.reduce((a, r) => a + r.extraPcs, 0);

  return (
    <div className="space-y-4">
      <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm">
        <p className="font-medium">O que é uma campanha</p>
        <p className="text-muted-foreground">
          É quando a montagem final roda uma quantidade de uma só família, seguida (pedido grande, recuperação de atraso ou lote fechado). Enquanto isso, as outras
          montagens continuam consumindo as outras famílias, então as máquinas compartilhadas precisam deixar estoque delas pronto antes.
        </p>
        <p className="text-muted-foreground">Informe a família e a quantidade para ver quando começar a preparar, o que precisa estar nos buffers e se isso cabe no que o estudo já dimensionou.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Família
          <NativeSelect value={modelId} onChange={(e) => setModelId(e.target.value)} aria-label="Família da campanha">
            {routed.map((m) => (
              <NativeSelectOption key={m.id} value={m.id}>
                {m.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Quantidade (pcs)
          <Input
            type="number"
            min={1}
            className="w-32"
            value={qty || ""}
            onChange={(e) => setQty(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>
      </div>

      {!plan ? null : plan.issue && !plan.steps.length ? (
        <p className="text-sm text-red-700 dark:text-red-300">{plan.issue}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Começar a preparar</p>
              <p className="text-2xl font-semibold tabular-nums">{Number.isFinite(plan.leadH) ? fmtH(plan.leadH) : "—"}</p>
              <p className="text-xs text-muted-foreground">
                {Number.isFinite(plan.leadDays) ? `antes do fim da campanha (≈ ${fmt1(plan.leadDays)} ${plan.leadDays >= 2 ? "dias" : "dia"} de ${fmtH(H)})` : "antes do fim da campanha"}
              </p>
              {plan.driverId ? <p className="text-xs text-muted-foreground">{`quem define: ${fa.machines[plan.driverId]?.name ?? plan.driverId}`}</p> : null}
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Montagem final começa com</p>
              <p className="text-2xl font-semibold tabular-nums">
                {plan.triggerBoxes != null ? plural(plan.triggerBoxes, "caixa", "caixas") : `${fmt0(plan.triggerPcs)} pcs`}
              </p>
              <p className="text-xs text-muted-foreground">
                {`de ${name(modelId)} no buffer ${lastStep?.bufferLabel ?? ""}, para a ${lastStep?.name ?? ""} começar sem parar`}
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Duração da campanha</p>
              <p className="text-2xl font-semibold tabular-nums">{fmtH(plan.qty / (lastStep?.rate || 1))}</p>
              <p className="text-xs text-muted-foreground">{`para ${fmt0(plan.qty)} pcs na velocidade plena da ${lastStep?.name ?? ""}`}</p>
            </div>
          </div>
          {plan.issue && <p className="text-sm text-red-700 dark:text-red-300">{plan.issue}</p>}

          {rows.length > 0 && (
            <section aria-labelledby="camp-buffers" className="space-y-2">
              <h3 id="camp-buffers" className="text-sm font-semibold">
                O que a campanha pede dos buffers
              </h3>
              <p className={`text-sm ${short.length ? "font-medium text-amber-900 dark:text-amber-200" : "text-muted-foreground"}`}>
                {short.length
                  ? `Faltam ${shortBoxes != null ? plural(shortBoxes, "caixa", "caixas") : `${fmt0(shortPcs)} pcs`} em ${plural(short.length, "buffer", "buffers")} além do dimensionado.`
                  : "Tudo o que a campanha pede cabe no que o estudo já dimensionou."}
              </p>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Buffer</TableHead>
                      <TableHead scope="col">Família</TableHead>
                      <TableHead scope="col" className="text-right">Precisa na campanha</TableHead>
                      <TableHead scope="col" className="text-right">Já dimensionado</TableHead>
                      <TableHead scope="col">Situação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={`${r.boundary}|${r.modelId}`}>
                        <TableHead scope="row" className="font-medium">{r.label}</TableHead>
                        <TableCell>
                          {name(r.modelId)}
                          <span className="block text-xs text-muted-foreground">{r.isCampaignModel ? "família da campanha" : "estoque antecipado"}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{qtyText(r.needBoxes, r.needPcs)}</TableCell>
                        <TableCell className="text-right tabular-nums">{qtyText(r.sizedBoxes, r.sizedPcs)}</TableCell>
                        <TableCell className={r.extraPcs > 0.5 ? "font-medium text-amber-900 dark:text-amber-200" : "text-muted-foreground"}>
                          {r.extraPcs > 0.5 ? `faltam ${r.extraBoxes != null ? plural(r.extraBoxes, "caixa", "caixas") : `${fmt0(r.extraPcs)} pcs`}` : "cabe"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          )}

          {Number.isFinite(plan.leadH) && (
            <figure className="overflow-x-auto rounded-lg border p-3">
              <figcaption className="mb-2 text-sm font-semibold">Linha do tempo (h antes do fim da campanha)</figcaption>
              <svg
                viewBox={`0 0 ${W} ${plan.steps.length * rowH + 30}`}
                className="w-full min-w-[640px]"
                role="img"
                aria-label={`Linha do tempo: começar ${fmtH(plan.leadH)} antes do fim.`}
              >
                {plan.steps.map((s, i) => {
                  const y = i * rowH + 4;
                  const bar = (a: number, b: number, fill: string, op = 1) =>
                    b > a ? <rect x={x(a)} y={y} width={Math.max(1, x(b) - x(a))} height={rowH - 10} fill={fill} fillOpacity={op} rx={3} /> : null;
                  return (
                    <g key={s.machineId + i}>
                      <text x={0} y={y + 14} fontSize={12} fill="currentColor">
                        {s.name}
                      </text>
                      {Number.isFinite(s.prepH) && bar(s.prepStart, s.runStart - s.setupH, C4, 0.5)}
                      {bar(s.runStart - s.setupH, s.runStart, C1)}
                      {bar(s.runStart, s.runEnd, C3)}
                    </g>
                  );
                })}
                {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                  const t = -span + f * span;
                  return (
                    <text key={f} x={x(t)} y={plan.steps.length * rowH + 22} fontSize={11} textAnchor="middle" fill={MUTED}>
                      {fmt1(Math.abs(t))}
                    </text>
                  );
                })}
              </svg>
              <ul className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                <li><span className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: C4, opacity: 0.5 }} />Antecipar outras famílias (lotes maiores, menos trocas)</li>
                <li><span className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: C1 }} />Troca</li>
                <li><span className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: C3 }} />Campanha</li>
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">O zero da direita é o fim da campanha; os números à esquerda são horas antes dele.</p>
            </figure>
          )}

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Máquina</TableHead>
                  <TableHead scope="col" className="text-right">Velocidade</TableHead>
                  <TableHead scope="col" className="text-right">Começa (h antes)</TableHead>
                  <TableHead scope="col">Estoque de partida da campanha</TableHead>
                  <TableHead scope="col">Antecipar das outras famílias</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plan.steps.map((s, i) => (
                  <TableRow key={s.machineId + i}>
                    <TableHead scope="row" className="font-medium">
                      {s.name}
                      {s.issue && <span className="block text-xs font-normal text-red-700 dark:text-red-300">{s.issue}</span>}
                    </TableHead>
                    <TableCell className="text-right tabular-nums">{fmt1(s.rate)} pcs/h</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtH(-(s.runStart - s.setupH))}</TableCell>
                    <TableCell className="text-sm">
                      {i === 0
                        ? "—"
                        : `${s.preStockBoxes != null ? plural(s.preStockBoxes, "caixa", "caixas") : `${fmt0(s.preStockPcs)} pcs`} em ${s.bufferLabel}; pico ${s.peakBoxes != null ? plural(s.peakBoxes, "caixa", "caixas") : `${fmt0(s.peakPcs)} pcs`}`}
                    </TableCell>
                    <TableCell className="text-sm">
                      {s.others.length
                        ? s.others.map((o) => (
                            <span key={o.modelId} className="block">
                              {`${name(o.modelId)}: ${o.boxes != null ? plural(o.boxes, "caixa", "caixas") : `${fmt0(o.pcs)} pcs`} em ${o.where}`}
                            </span>
                          ))
                        : "—"}
                      {s.prepH > 0 && Number.isFinite(s.prepH) ? (
                        <span className="block text-xs text-muted-foreground">
                          {s.skippedSetups > 0
                            ? `lotes maiores por ${fmtH(s.prepH)}, pulando ${plural(s.skippedSetups, "rodada de troca", "rodadas de troca")}`
                            : `leva ${fmtH(s.prepH)} usando a folga`}
                        </span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <CampaignCurveCard sc={sc} fa={fa} modelId={modelId} qty={qty} name={name(modelId)} />
        </>
      )}
    </div>
  );
}

function MachineImpact({ sc, fa }: { sc: Scenario; fa: FlowAnalysis }) {
  const used = Object.values(fa.machines).filter((p) => p.members.length);
  // abre na máquina que define o ciclo: é onde a melhoria aparece
  const driverId = fa.driver.kind === "setup" ? fa.driver.machineId : null;
  const [id, setId] = useState(used.find((p) => p.id === driverId)?.id ?? used.find((p) => p.cyclic)?.id ?? used[0]?.id ?? "");
  const [kind, setKind] = useState<"troca" | "ct">(used.find((p) => p.id === id)?.cyclic ? "troca" : "ct");
  const cur = used.find((p) => p.id === id);
  const k = cur?.cyclic ? kind : "ct";
  const curve = useMemo(() => (id ? machineCurve(sc, fa, id, k) : null), [sc, fa, id, k]);
  const todayPt = curve?.points.find((p) => p.today);
  const today = todayPt?.value ?? null;
  const best = curve?.points.find((p) => !p.today && p.pct === (k === "troca" ? "−50%" : "−10%"));
  const crit = curve?.points.filter((p) => p.value == null).map((p) => p.label) ?? [];
  const boxesText = todayPt?.boxes != null && best?.boxes != null ? ` Em caixas: ${todayPt.boxes} → ${best.boxes}.` : "";
  const driverName = driverId && driverId !== id ? fa.machines[driverId]?.name : null;
  const summary = !cur
    ? "Sem máquinas com demanda."
    : today == null
      ? "Resolva a capacidade para simular."
      : `${k === "troca" ? "Troca" : "CT"} de ${todayPt?.label} → ${best?.label} na ${cur.name}: ${best?.value == null ? "sem capacidade" : `${fmt0(best.value)} pcs (${today - best.value >= 1 ? `−${fmt0(today - best.value)}` : "sem ganho"})`} frente a ${fmt0(today)} pcs hoje.${boxesText}${crit.length ? ` Zona crítica (sem capacidade): ${crit.join(", ")}.` : ""}`;
  const data = (curve?.points ?? []).map((p) => ({ name: p.label, pct: p.pct, Total: p.value, boxes: p.boxes, crit: p.value == null, today: p.today }));
  return (
    <figure className="space-y-2 rounded-lg border p-3">
      <figcaption className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">Impacto por máquina</p>
          <p className="text-xs text-muted-foreground">Estoque necessário nos buffers (pcs, sem arredondar a caixas) mudando só a troca ou o CT da máquina escolhida.</p>
        </div>
        <div className="flex gap-2">
          <NativeSelect aria-label="Máquina" value={id} onChange={(e) => setId(e.target.value)} className="w-36">
            {used.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <div role="group" aria-label="Alavanca" className="flex rounded-md border p-0.5">
            {(["troca", "ct"] as const).map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={k === x}
                disabled={x === "troca" && !cur?.cyclic}
                onClick={() => setKind(x)}
                className={`rounded px-2 py-1 text-xs font-medium disabled:opacity-40 ${k === x ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                {x === "troca" ? "Troca" : "CT"}
              </button>
            ))}
          </div>
        </div>
      </figcaption>
      <div className="h-64" role="img" aria-label={summary}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ right: 8, top: 18 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" interval={0} height={40} tick={<TwoLineTick data={data} />} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
            <Tooltip
              {...tip}
              formatter={(v, _n, item) => {
                if (v == null) return "sem capacidade";
                const bx = (item as { payload?: { boxes?: number | null } } | undefined)?.payload?.boxes;
                return `${fmt0(Number(v))} pcs${bx != null ? ` (${plural(bx, "caixa", "caixas")})` : ""}`;
              }}
            />
            {data.filter((d) => d.crit).map((d) => (
              <ReferenceArea key={d.name} x1={d.name} x2={d.name} fill="#DF001D" fillOpacity={0.12} />
            ))}
            <Bar dataKey="Total" name="Estoque necessário" fill={C3} radius={[4, 4, 0, 0]}>
              <LabelList dataKey="Total" position="top" style={{ fontSize: 11, fill: "var(--foreground)" }} formatter={(v: unknown) => (v == null ? "—" : fmt0(Number(v)))} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs font-medium">{summary}</p>
      {driverName && <p className="text-xs text-muted-foreground">{`O ciclo é definido por ${driverName}: melhorias nela tendem a render mais.`}</p>}
      {!cur?.cyclic && cur && <p className="text-xs text-muted-foreground">Esta máquina não tem troca de família; só o CT se aplica.</p>}
    </figure>
  );
}

function TwoLineTick({ x, y, payload, data }: { x?: number; y?: number; payload?: { value: string; index: number }; data: { name: string; pct: string; today: boolean }[] }) {
  const d = data[payload?.index ?? 0];
  return (
    <g transform={`translate(${x ?? 0},${y ?? 0})`}>
      <text dy={12} textAnchor="middle" fontSize={12} fontWeight={d?.today ? 700 : 500} fill="var(--foreground)">
        {payload?.value}
      </text>
      <text dy={26} textAnchor="middle" fontSize={10} fill={MUTED}>
        {d?.pct}
      </text>
    </g>
  );
}

function CampaignCurveCard({ sc, fa, modelId, qty, name }: { sc: Scenario; fa: FlowAnalysis; modelId: string; qty: number; name: string }) {
  const c = useMemo(() => (modelId && qty > 0 ? campaignCurve(sc, fa, modelId, qty) : null), [sc, fa, modelId, qty]);
  if (!c) return null;
  const data = c.points.map((p) => ({ name: fmt0(p.qty), Estoque: p.stock, Prazo: p.leadH }));
  const cur = c.points.find((p) => p.today);
  const summary = cur?.leadH != null
    ? `${fmt0(qty)} ${name}: antecipar ${fmt0(cur.stock ?? 0)} ${c.unit} das outras famílias e começar ${fmtH(cur.leadH)} antes do fim. A linha tracejada marca a quantidade informada.`
    : "Sem capacidade para essa campanha com os dados atuais.";
  return (
    <ChartCard title="Quantidade da campanha × estoque e prazo" question="Quanto maior a campanha, quanto estoque das outras famílias e quanto tempo antes é preciso?" summary={summary}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ right: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis yAxisId="s" allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis yAxisId="h" orientation="right" tick={{ fontSize: 11, fill: MUTED }} unit=" h" />
          <Tooltip {...tip} formatter={(v, n) => (v == null ? "sem capacidade" : n === "Prazo" ? fmtH(Number(v)) : `${fmt0(Number(v))} ${c.unit}`)} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {cur && <ReferenceLine yAxisId="s" x={fmt0(cur.qty)} stroke={MUTED} strokeDasharray="4 4" />}
          <Line yAxisId="s" type="monotone" dataKey="Estoque" name={`Estoque antecipado (${c.unit})`} stroke={C3} strokeWidth={2} dot={{ r: 3 }} />
          <Line yAxisId="h" type="monotone" dataKey="Prazo" name="Prazo (h antes do fim)" stroke={C1} strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
