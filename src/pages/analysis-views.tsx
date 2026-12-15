import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmt0, fmt1, fmtH, plural, type Scenario } from "@/lib/buffer-engine";
import type { FlowAnalysis } from "@/lib/flow-engine";
import { campaignCurve, machineCurve, planCampaign, whatIf } from "@/lib/flow-campaign";

const C1 = "var(--chart-1)";
const C2 = "var(--chart-2)";
const C3 = "var(--chart-3)";
const C4 = "var(--chart-4, #9ca3af)";
const MUTED = "var(--muted-foreground)";
const tip = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 } };

function ChartCard({ title, question, children, summary }: { title: string; question: string; children: React.ReactNode; summary: string }) {
  return (
    <figure className="space-y-2 rounded-lg border p-3">
      <figcaption>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{question}</p>
      </figcaption>
      <div className="h-64" role="img" aria-label={summary}>
        {children}
      </div>
      <p className="text-xs text-muted-foreground">{summary}</p>
    </figure>
  );
}

export function AnalysisPanel({ sc, fa }: { sc: Scenario; fa: FlowAnalysis }) {
  const H = fa.hoursPerDay;
  const wi = useMemo(() => whatIf(sc, fa), [sc, fa]);
  const load = Object.values(fa.machines)
    .filter((p) => p.members.length)
    .map((p) => ({
      name: p.name,
      Produção: +p.loadH.toFixed(2),
      Troca: +p.setupLossH.toFixed(2),
      Folga: +Math.max(0, H + p.extraAvailH - p.loadH - p.setupLossH).toFixed(2),
    }));
  const comp = fa.supermarkets.map((s) => {
    const list = fa.buffers.filter((b) => b.boundary === s.boundary && b.status === "ok");
    const sum = (f: (b: (typeof list)[number]) => number) => Math.round(list.reduce((a, b) => a + f(b), 0));
    return {
      name: sc.buffers[s.boundary]?.code ?? String(s.boundary),
      "Lotes da máquina anterior": sum((b) => b.swingIn),
      "Lotes da máquina seguinte": sum((b) => b.swingOut),
      Pausas: sum((b) => b.breakPcs),
      Segurança: sum((b) => b.safetyPcs),
    };
  });
  const top = wi.opportunities.slice(0, 8).map((o) => ({ name: `${o.name} · ${o.action}`, Caixas: o.saved }));
  const tight = load.reduce((a, b) => (b.Folga < a.Folga ? b : a), load[0] ?? { name: "—", Folga: 0 });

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
          summary={load.length ? `Menor folga: ${tight.name}, com ${fmtH(tight.Folga)} por dia. Linha tracejada = ${fmtH(H)} da linha.` : "Sem máquinas com demanda."}
        >
          <ResponsiveContainer>
            <BarChart data={load} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fill: MUTED }} />
              <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 11, fill: MUTED }} />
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
          summary={comp.length ? "Lotes grandes vêm de pouca folga ou troca longa na máquina. Peças em pausas vêm de máquinas que rodam nas paradas." : "Sem buffers calculados."}
        >
          <ResponsiveContainer>
            <BarChart data={comp} margin={{ right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} />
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
          title="Onde atacar primeiro (caixas economizadas)"
          question="Troca −50% ou CT −10%, uma máquina por vez."
          summary={top.length ? `Maior ganho: ${top[0].name}, −${plural(top[0].Caixas, "caixa", "caixas")}.` : "Nenhuma melhoria isolada reduz caixas com os dados atuais."}
        >
          <ResponsiveContainer>
            <BarChart data={top} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
              <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11, fill: MUTED }} />
              <Tooltip {...tip} />
              <Bar dataKey="Caixas" fill={C2} />
            </BarChart>
          </ResponsiveContainer>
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
  const name = (id: string) => sc.models.find((m) => m.id === id)?.name ?? id;
  const H = fa.hoursPerDay;

  const span = plan && plan.steps.length ? Math.max(1e-6, plan.leadH) : 1;
  const W = 760;
  const L = 110;
  const x = (t: number) => L + ((t + span) / span) * (W - L - 10);
  const rowH = 30;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Modelo
          <NativeSelect value={modelId} onChange={(e) => setModelId(e.target.value)} aria-label="Modelo da campanha">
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
        <p className="max-w-xl text-xs text-muted-foreground">
          A montagem final puxa a campanha quando o buffer antes dela tiver o estoque de partida. As máquinas anteriores começam antes só o necessário
          para cobrir a diferença de velocidade, e antecipam (com a folga) o estoque dos outros modelos que as montagens continuam consumindo.
        </p>
      </div>

      {!plan ? null : plan.issue && !plan.steps.length ? (
        <p className="text-sm text-red-700 dark:text-red-300">{plan.issue}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Comece a preparar</p>
              <p className="text-2xl font-semibold tabular-nums">{Number.isFinite(plan.leadH) ? fmtH(plan.leadH) : "—"}</p>
              <p className="text-xs text-muted-foreground">
                antes do fim da campanha{Number.isFinite(plan.leadDays) ? ` (≈ ${fmt1(plan.leadDays)} dia${plan.leadDays >= 2 ? "s" : ""} de ${fmtH(H)})` : ""}
                {plan.driverId ? `; quem define: ${fa.machines[plan.driverId]?.name ?? plan.driverId}` : ""}
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Gatilho da montagem final</p>
              <p className="text-2xl font-semibold tabular-nums">
                {plan.triggerBoxes != null ? plural(plan.triggerBoxes, "caixa", "caixas") : `${fmt0(plan.triggerPcs)} pcs`}
              </p>
              <p className="text-xs text-muted-foreground">
                de {name(modelId)} no buffer {plan.steps[plan.steps.length - 1]?.bufferLabel ?? ""} para a {plan.steps[plan.steps.length - 1]?.name} começar sem parar
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Montagem final dedicada</p>
              <p className="text-2xl font-semibold tabular-nums">{fmtH(plan.qty / (plan.steps[plan.steps.length - 1]?.rate || 1))}</p>
              <p className="text-xs text-muted-foreground">para {fmt0(plan.qty)} pcs na velocidade plena</p>
            </div>
          </div>
          {plan.issue && <p className="text-sm text-red-700 dark:text-red-300">{plan.issue}</p>}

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
                      {fmt1(-t)}
                    </text>
                  );
                })}
              </svg>
              <ul className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                <li><span className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: C4, opacity: 0.5 }} />Antecipar outros modelos (lotes maiores, menos trocas)</li>
                <li><span className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: C1 }} />Troca</li>
                <li><span className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: C3 }} />Campanha</li>
              </ul>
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
                  <TableHead scope="col">Antecipar dos outros modelos</TableHead>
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
                        ? s.others.map((o) => `${name(o.modelId)}: ${o.boxes != null ? plural(o.boxes, "caixa", "caixas") : `${fmt0(o.pcs)} pcs`} em ${o.where}`).join("; ")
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
  const [id, setId] = useState(used.find((p) => p.cyclic)?.id ?? used[0]?.id ?? "");
  const [kind, setKind] = useState<"troca" | "ct">(used.find((p) => p.id === id)?.cyclic ? "troca" : "ct");
  const cur = used.find((p) => p.id === id);
  const k = cur?.cyclic ? kind : "ct";
  const curve = useMemo(() => (id ? machineCurve(sc, fa, id, k) : null), [sc, fa, id, k]);
  const todayPt = curve?.points.find((p) => p.today);
  const today = todayPt?.value ?? null;
  const unit = curve?.unit === "caixas" ? "caixas" : "pcs";
  const best = curve?.points.find((p) => !p.today && p.pct === (k === "troca" ? "−50%" : "−10%"));
  const crit = curve?.points.filter((p) => p.value == null).map((p) => p.label) ?? [];
  const summary = !cur
    ? "Sem máquinas com demanda."
    : today == null
      ? "Resolva a capacidade para simular."
      : `${k === "troca" ? "Troca" : "CT"} de ${todayPt?.label} → ${best?.label} na ${cur.name}: ${best?.value == null ? "sem capacidade" : `${fmt0(best.value)} ${unit} (${today - best.value > 0 ? `−${fmt0(today - best.value)}` : "sem ganho"})`} frente a ${fmt0(today)} hoje.${crit.length ? ` Zona crítica (sem capacidade): ${crit.join(", ")}.` : ""}`;
  const data = (curve?.points ?? []).map((p) => ({ name: p.label, pct: p.pct, Total: p.value, crit: p.value == null, today: p.today }));
  return (
    <figure className="space-y-2 rounded-lg border p-3">
      <figcaption className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">Impacto por máquina</p>
          <p className="text-xs text-muted-foreground">{`Supermercado total (${unit}) mudando só a troca ou o CT da máquina escolhida.`}</p>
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
                {x === "troca" ? "Changeover" : "CT"}
              </button>
            ))}
          </div>
        </div>
      </figcaption>
      <div className="h-64" role="img" aria-label={summary}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" interval={0} height={40} tick={<TwoLineTick data={data} />} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
            <Tooltip {...tip} formatter={(v) => (v == null ? "sem capacidade" : `${fmt0(Number(v))} ${unit}`)} />
            {data.filter((d) => d.crit).map((d) => (
              <ReferenceArea key={d.name} x1={d.name} x2={d.name} fill="#DF001D" fillOpacity={0.12} />
            ))}
            <Bar dataKey="Total" fill={C3} radius={[4, 4, 0, 0]}>
              <LabelList dataKey="Total" position="top" style={{ fontSize: 11, fill: "var(--foreground)" }} formatter={(v: unknown) => (v == null ? "—" : fmt0(Number(v)))} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-muted-foreground">{summary}</p>
      {!cur?.cyclic && cur && <p className="text-xs text-muted-foreground">Esta máquina não tem troca de modelo; só o CT se aplica.</p>}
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
    ? `${fmt0(qty)} ${name}: antecipar ${fmt0(cur.stock ?? 0)} ${c.unit} dos outros modelos e começar ${fmtH(cur.leadH)} antes do fim. A linha tracejada marca a quantidade informada.`
    : "Sem capacidade para essa campanha com os dados atuais.";
  return (
    <ChartCard title="Quantidade da campanha × estoque e prazo" question="Quanto maior a campanha, quanto estoque dos outros modelos e quanto tempo antes é preciso?" summary={summary}>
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
