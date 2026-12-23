import { useMemo } from "react";
import { ArrowRight, GitCompareArrows } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { analyzeScenario, stackBlocks, type ValueCategory, type YamazumiData } from "@/lib/yamazumi-domain";
import { changeCounts, compareData, defaultBase, movedFrom, movedTo, revisionSeries, type Comparison, type ElementChange, type MetricId, type MetricRow, type RevisionPoint, type ValueMix } from "@/lib/yamazumi-revisions";
import type { YScenario } from "@/lib/yamazumi-store";
import { fmtPct, fmtS, Y_STATUS } from "@/lib/yamazumi-format";

const METRIC_LABEL: Record<MetricId, string> = {
  ct: "Scenario CT",
  efficiency: "Balance efficiency",
  content: "Work content",
  va: "Value added",
  operators: "Operators",
  minOperators: "Minimum operators",
};
const count = (v: number | null) => (v === null ? "—" : String(v));
const fmt = (id: MetricId, v: number | null) => (id === "ct" || id === "content" ? fmtS(v) : id === "efficiency" || id === "va" ? fmtPct(v) : count(v));
const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
function fmtDelta(id: MetricId, d: number | null) {
  if (d === null) return "—";
  if (Math.abs(d) < 1e-9) return "0";
  const a = Math.abs(d);
  if (id === "ct" || id === "content") return `${sign(d)}${a.toFixed(1)} s`;
  if (id === "efficiency" || id === "va") return `${sign(d)}${(a * 100).toFixed(1)} pp`;
  return `${sign(d)}${a}`;
}
/** verde = melhorou, vermelho = piorou, cinza = igual ou só informativo */
function tone(m: MetricRow) {
  if (m.delta === null || Math.abs(m.delta) < 1e-9 || !m.better) return "text-muted-foreground";
  return (m.better === "lower") === m.delta < 0 ? "text-emerald-700" : "text-red-600";
}
const revLabel = (s: Pick<YScenario, "revision" | "status">) => `Rev. ${s.revision} · ${Y_STATUS[s.status].label}`;

function ChangeRow({ c }: { c: ElementChange }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-sm">
      <Badge variant="outline" className={cn("shrink-0", c.kind === "added" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : c.kind === "removed" ? "border-red-300 bg-red-50 text-red-700" : "border-sky-300 bg-sky-50 text-sky-800")}>
        {c.kind === "added" ? "Added" : c.kind === "removed" ? "Removed" : "Changed"}
      </Badge>
      <span className="font-medium" data-no-translate>
        {c.name || "—"}
      </span>
      <span className="text-xs text-muted-foreground" data-no-translate>
        {c.operator}
      </span>
      {c.changes.map((x, i) => (
        <span key={i} className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 text-xs">
          <span className="text-muted-foreground">{x.field}</span>
          {x.model && (
            <span className="text-muted-foreground" data-no-translate>
              {`(${x.model})`}
            </span>
          )}
          <span className="tabular-nums" data-no-translate>
            {x.from}
          </span>
          <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
          <span className="font-medium tabular-nums" data-no-translate>
            {x.to}
          </span>
        </span>
      ))}
    </li>
  );
}

const BLOCK_BG: Record<ValueCategory, string> = { VA: "bg-emerald-500", NNVA: "bg-amber-400", NVA: "bg-primary" };
const MIRROR_H = 240;

interface MirrorSide {
  title: string;
  /** motivo da revisão, se houver */
  note?: string;
  data: YamazumiData;
  targetCt: number | null;
  /** elemento (id) → "← Op 7" / "→ Op 8": de onde veio ou para onde foi */
  notes?: Map<string, string>;
  /** operador (id) → diferença de ciclo em relação à outra versão */
  deltas?: Map<string, number>;
}
/** Colunas empilhadas (como o gráfico Yamazumi) de uma versão; `marked` = elementos que mudaram, com contorno e nome. */
function MirrorColumns({ side, scale, marked }: { side: MirrorSide; scale: number; marked: Set<string> }) {
  const r = analyzeScenario(side.data, side.targetCt);
  const view = r.ct ? r.views[r.ct.viewIndex] : null;
  if (!view) return <p className="py-10 text-center text-xs text-muted-foreground">No chart for this version (check the families and the mix).</p>;
  const cols = `repeat(${Math.max(1, side.data.operators.length)}, minmax(52px, 1fr))`;
  return (
    <div className="overflow-x-auto">
      <div className="relative grid items-end gap-3 border-b border-l px-1" style={{ height: MIRROR_H, gridTemplateColumns: cols }}>
        {side.targetCt ? (
          <div className="pointer-events-none absolute left-0 z-10 w-full border-t-2 border-dashed border-red-600" style={{ bottom: side.targetCt * scale }}>
            <span className="absolute -top-4 right-0 rounded bg-red-600 px-1 text-[10px] font-semibold text-white" data-no-translate>
              {fmtS(side.targetCt)}
            </span>
          </div>
        ) : null}
        {side.data.operators.map((o) => {
          const blocks = stackBlocks(view.elements, o.id, false);
          const cyc = blocks.reduce((t, b) => t + b.seconds, 0);
          const d = side.deltas?.get(o.id);
          return (
            <div key={o.id} className="flex h-full flex-col items-center justify-end">
              {d !== undefined && Math.abs(d) >= 0.05 && (
                <span className="text-[9px] font-medium tabular-nums text-muted-foreground" data-no-translate>
                  {`${sign(d)}${Math.abs(d).toFixed(1)} s`}
                </span>
              )}
              <span className="mb-0.5 text-[10px] font-semibold tabular-nums" data-no-translate>
                {fmtS(cyc)}
              </span>
              <div className="mx-auto flex w-full max-w-24 flex-col-reverse">
                {blocks.map((b) => {
                  const isMarked = marked.has(b.id);
                  const note = side.notes?.get(b.id);
                  const h = Math.max(2, b.seconds * scale);
                  return (
                    <div
                      key={b.id}
                      title={`${b.name} · ${fmtS(b.seconds)}${note ? ` · ${note}` : ""}`}
                      className={cn("overflow-hidden border-t border-white/70", BLOCK_BG[b.valueCategory], isMarked && "relative z-[5] ring-2 ring-neutral-900 ring-inset")}
                      style={{ height: h }}
                    >
                      {isMarked && h >= 12 && (
                        <span className={cn("block truncate px-1 text-[9px] font-semibold leading-3", b.valueCategory === "NVA" ? "text-white" : "text-neutral-950")} style={{ lineHeight: `${Math.min(h, 14)}px` }} data-no-translate>
                          {note ? `${note} ${b.name}` : b.name}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="grid gap-3 px-1" style={{ gridTemplateColumns: cols }}>
        {side.data.operators.map((o) => (
          <span key={o.id} className="pt-0.5 text-center text-[10px] font-medium" data-no-translate>
            {o.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Antes e agora lado a lado, na mesma escala e com a mesma legenda de cores do gráfico Yamazumi. */
function MirrorChart({ before, after, marked }: { before: MirrorSide; after: MirrorSide; marked: Set<string> }) {
  const tallest = (s: MirrorSide) => {
    const r = analyzeScenario(s.data, s.targetCt);
    const v = r.ct ? r.views[r.ct.viewIndex] : null;
    return Math.max(s.targetCt ?? 0, ...(v ? v.analysis.cycles.map((c) => c.total) : [0]));
  };
  const scale = (MIRROR_H - 24) / (Math.max(1, tallest(before), tallest(after)) * 1.05);
  return (
    <div className="space-y-2">
      <div className="grid gap-4 lg:grid-cols-2">
        {[before, after].map((side, i) => (
          <div key={i} className="min-w-0 rounded-lg border p-3">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <span className={cn("rounded px-1.5 py-0.5 text-xs", i === 0 ? "bg-neutral-200 text-neutral-700" : "bg-blue-600 text-white")}>{i === 0 ? "Before" : "Now"}</span>
              <span className="text-muted-foreground">{side.title}</span>
            </h3>
            {side.note ? (
              <p className="-mt-1 mb-2 text-xs text-muted-foreground italic" data-no-translate>
                {side.note}
              </p>
            ) : null}
            <MirrorColumns side={side} scale={scale} marked={marked} />
          </div>
        ))}
      </div>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {(["VA", "NNVA", "NVA"] as ValueCategory[]).map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <span className={cn("size-3 rounded-sm", BLOCK_BG[c])} aria-hidden="true" /> {c}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-neutral-300 ring-2 ring-neutral-900 ring-inset" aria-hidden="true" /> Outlined = changed between the two versions
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-3 border-l-[3px] border-dashed border-red-600" aria-hidden="true" /> Target CT
        </li>
      </ul>
    </div>
  );
}

/** Linha com o valor de cada revisão (CT ou eficiência); a revisão aberta tem anel e as aprovadas pontos verdes. */
function TrendChart({ title, points, value, fmtV, target, lowerIsBetter }: { title: string; points: RevisionPoint[]; value: (p: RevisionPoint) => number | null; fmtV: (v: number) => string; target?: number | null; lowerIsBetter: boolean }) {
  const W = 360;
  const H = 150;
  const padX = 34;
  const vals = points.map(value).filter((v): v is number => v !== null);
  if (vals.length < 2) return null;
  const minV = Math.min(...vals, ...(target ? [target] : []));
  const maxV = Math.max(...vals, ...(target ? [target] : []));
  // margem em cima e embaixo; se os valores forem iguais a linha fica no meio, e não colada no fundo
  const pad = (maxV - minV) * 0.2 || Math.max(1, Math.abs(maxV) * 0.1);
  const lo = minV - pad;
  const span = maxV + pad - lo;
  const y = (v: number) => 24 + (1 - (v - lo) / span) * (H - 58);
  const x = (i: number) => padX + (points.length === 1 ? 0 : (i / (points.length - 1)) * (W - 2 * padX));
  const line = points.flatMap((p, i) => (value(p) === null ? [] : [`${x(i)},${y(value(p) as number)}`])).join(" ");
  const first = vals[0];
  const last = vals[vals.length - 1];
  const good = lowerIsBetter ? last < first : last > first;
  return (
    <div className="min-w-0 rounded-lg border p-3">
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto max-h-44 w-full" role="img" aria-label={title}>
        {target ? (
          <g>
            <line x1={padX - 8} x2={W - padX + 8} y1={y(target)} y2={y(target)} stroke="#dc2626" strokeWidth="2" strokeDasharray="5 4" />
            <text x={W - padX + 8} y={y(target) - 4} textAnchor="end" fontSize="9" fill="#dc2626" fontWeight="600">
              {fmtV(target)}
            </text>
          </g>
        ) : null}
        <polyline points={line} fill="none" stroke={Math.abs(last - first) < 1e-9 ? "#737373" : good ? "#047857" : "#dc2626"} strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((p, i) => {
          const v = value(p);
          if (v === null) return null;
          return (
            <g key={p.key}>
              {p.current && <circle cx={x(i)} cy={y(v)} r="8" fill="none" stroke="#2563eb" strokeWidth="2" />}
              <circle cx={x(i)} cy={y(v)} r="4.5" fill={p.status === "aprovado" ? "#10b981" : p.status === "obsoleto" ? "#a3a3a3" : "#fbbf24"} stroke="#fff" strokeWidth="1.5" />
              <text x={x(i)} y={y(v) - 11} textAnchor="middle" fontSize="10" fontWeight="600" fill="#171717">
                {fmtV(v)}
              </text>
              <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="#525252">
                {`Rev. ${p.revision}`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Resumo de uma olhada: CT, eficiência e quantos elementos mudaram (e de que jeito). */
function Headline({ cmp }: { cmp: Comparison }) {
  const [ct, ef] = cmp.metrics;
  const n = changeCounts(cmp);
  const same = (m: MetricRow) => m.delta === null || Math.abs(m.delta) < 1e-9 || (m.id === "ct" && Math.abs(m.delta) < 0.05);
  const pill = (m: MetricRow, title: string) => (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className="text-lg font-semibold tabular-nums" data-no-translate>
        {`${fmt(m.id, m.before)} → ${fmt(m.id, m.after)}`}
      </p>
      {same(m) ? (
        <p className="text-xs text-muted-foreground">Unchanged</p>
      ) : (
        <p className={cn("text-xs font-semibold tabular-nums", tone(m))} data-no-translate>
          {fmtDelta(m.id, m.delta)}
          {m.id === "ct" && m.before && m.delta !== null ? ` (${(Math.abs(m.delta) / m.before * 100).toFixed(1)}%)` : ""}
        </p>
      )}
    </div>
  );
  const chips: [string, number][] = [
    ["Moved", n.moved],
    ["Time changed", n.retimed],
    ["Edited", n.edited],
    ["Added", n.added],
    ["Removed", n.removed],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {pill(ct, "Scenario CT")}
      {pill(ef, "Balance efficiency")}
      <div className="rounded-lg border p-3">
        <p className="text-xs text-muted-foreground">Elements changed</p>
        <p className="text-lg font-semibold tabular-nums" data-no-translate>
          {n.total}
        </p>
        {n.total === 0 ? (
          <p className="text-xs text-muted-foreground">No changes</p>
        ) : (
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {chips
              .filter(([, v]) => v > 0)
              .map(([k, v]) => (
                <span key={k} className="whitespace-nowrap">
                  <span>{k}</span> <span className="font-semibold tabular-nums text-foreground" data-no-translate>{v}</span>
                </span>
              ))}
          </p>
        )}
      </div>
    </div>
  );
}

/** Onde o tempo do operador está: VA / NNVA / NVA antes e agora, na mesma escala, com a diferença de cada categoria. */
function MixChart({ before, after }: { before: ValueMix; after: ValueMix }) {
  const cats: ValueCategory[] = ["VA", "NNVA", "NVA"];
  const total = (m: ValueMix) => m.VA + m.NNVA + m.NVA;
  const max = Math.max(total(before), total(after));
  if (max <= 0) return null;
  const rows: [string, ValueMix][] = [
    ["Before", before],
    ["Now", after],
  ];
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Composition of the work (operator seconds)</h3>
      <div className="space-y-1.5">
        {rows.map(([label, m]) => (
          <div key={label} className="flex items-center gap-3">
            <span className="w-14 shrink-0 text-xs text-muted-foreground">{label}</span>
            <div className="flex-1">
              <div className="flex h-7 overflow-hidden rounded" style={{ width: `${(total(m) / max) * 100}%` }}>
                {cats.map((c) =>
                  m[c] > 0 ? (
                    <div key={c} className={cn("flex items-center justify-center overflow-hidden text-[10px] font-semibold tabular-nums", BLOCK_BG[c], c === "NVA" ? "text-white" : "text-neutral-950")} style={{ width: `${(m[c] / total(m)) * 100}%` }} title={`${c} · ${fmtS(m[c])}`} data-no-translate>
                      {m[c] / total(m) >= 0.07 ? m[c].toFixed(1) : ""}
                    </div>
                  ) : null,
                )}
              </div>
            </div>
            <span className="w-16 shrink-0 text-right text-xs font-semibold tabular-nums" data-no-translate>
              {fmtS(total(m))}
            </span>
          </div>
        ))}
      </div>
      <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        {cats.map((c) => {
          const d = after[c] - before[c];
          const zero = Math.abs(d) < 0.05;
          // menos NNVA/NVA é bom; o VA só informa
          const color = zero || c === "VA" ? "text-muted-foreground" : d < 0 ? "text-emerald-700" : "text-red-600";
          return (
            <li key={c} className="flex items-center gap-1.5">
              <span className={cn("size-3 rounded-sm", BLOCK_BG[c])} aria-hidden="true" />
              <span>{c}</span>
              <span className={cn("font-semibold tabular-nums", color)} data-no-translate>
                {zero ? "0" : `${sign(d)}${Math.abs(d).toFixed(1)} s`}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Compara a tela atual (inclusive o que ainda não foi salvo) com outra revisão do mesmo trabalho, para usar durante o workshop. */
export function ComparePanel({ current, others, dirty, baseKey, onBaseChange }: { current: YScenario; others: YScenario[]; dirty: boolean; baseKey: string; onBaseChange: (key: string) => void }) {
  const [pick, setPick] = [baseKey, onBaseChange];
  // padrão: a revisão imediatamente anterior à atual (ou a mais nova, se esta for a primeira)
  const base = useMemo(() => {
    const chosen = others.find((o) => o.key === pick);
    if (chosen) return chosen;
    return defaultBase(others, current.revision);
  }, [others, pick, current.revision]);
  const series = useMemo(() => revisionSeries(others, current), [others, current]);
  const cmp = useMemo(() => (base ? compareData({ data: base.data, targetCt: base.targetCt }, { data: current.data, targetCt: current.targetCt }) : null), [base, current.data, current.targetCt]);

  if (!base || !cmp) {
    return (
      <section className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground shadow-sm" aria-label="Compare revisions">
        <GitCompareArrows className="mx-auto mb-2 size-6" aria-hidden="true" />
        There is no other revision of this scenario yet. Use New revision to keep this one as the baseline, then change the new one and compare here.
      </section>
    );
  }
  const axis = Math.max(1, current.targetCt ?? 0, base.targetCt ?? 0, ...cmp.operators.flatMap((o) => [o.before ?? 0, o.after ?? 0])) * 1.05;
  const pos = (v: number) => `${(v / axis) * 100}%`;
  const from = movedFrom(cmp);
  const to = movedTo(cmp);
  const deltas = new Map(cmp.operators.flatMap((o) => (o.before !== null && o.after !== null ? [[o.id, o.after - o.before] as [string, number]] : [])));

  return (
    <section className="space-y-5 rounded-xl border bg-card p-4 shadow-sm" aria-label="Compare revisions">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <GitCompareArrows className="size-4 text-primary" aria-hidden="true" /> Compare revisions
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Before</span>
            <NativeSelect aria-label="Revision to compare with" value={base.key} onChange={(e) => setPick(e.target.value)} className="w-52">
              {others.map((o) => (
                <NativeSelectOption key={o.key} value={o.key}>
                  {revLabel(o)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="flex items-center gap-2">
            <span className="text-muted-foreground">Now</span>
            <Badge variant="secondary">{revLabel(current)}</Badge>
            {dirty && <span className="text-xs text-muted-foreground">includes unsaved changes</span>}
          </span>
        </div>
      </div>

      <Headline cmp={cmp} />
      {cmp.same && <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No differences between these two versions yet. Make a change in this revision and the comparison updates here.</p>}

      <MirrorChart
        before={{ title: revLabel(base), note: base.data.note, data: base.data, targetCt: base.targetCt, notes: new Map([...to].map(([id, op]) => [id, `→ ${op}`])) }}
        after={{ title: revLabel(current), note: current.data.note, data: current.data, targetCt: current.targetCt, notes: new Map([...from].map(([id, op]) => [id, `← ${op}`])), deltas }}
        marked={new Set(cmp.changes.map((c) => c.id))}
      />
      <MixChart before={cmp.mix.before} after={cmp.mix.after} />

      {series.length > 1 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Evolution by revision</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <TrendChart title="Scenario CT" points={series} value={(p) => p.ct} fmtV={(v) => `${v.toFixed(1)} s`} target={current.targetCt} lowerIsBetter />
            <TrendChart title="Balance efficiency" points={series} value={(p) => p.efficiency} fmtV={(v) => `${(v * 100).toFixed(1)}%`} lowerIsBetter={false} />
          </div>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden="true" /> Approved
            </li>
            <li className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-amber-400" aria-hidden="true" /> Draft or in review
            </li>
            <li className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-neutral-400" aria-hidden="true" /> Obsolete
            </li>
            <li className="flex items-center gap-1.5">
              <span className="size-3 rounded-full border-2 border-blue-600" aria-hidden="true" /> Open now
            </li>
          </ul>
        </div>
      )}

      <div className="overflow-x-auto">
        <Table className="text-sm">
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead scope="col">Metric</TableHead>
              <TableHead scope="col" className="text-right">
                Before
              </TableHead>
              <TableHead scope="col" className="text-right">
                Now
              </TableHead>
              <TableHead scope="col" className="text-right">
                Change
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cmp.metrics.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-medium">{METRIC_LABEL[m.id]}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{fmt(m.id, m.before)}</TableCell>
                <TableCell className="text-right tabular-nums font-semibold">{fmt(m.id, m.after)}</TableCell>
                <TableCell className={cn("text-right tabular-nums font-semibold", tone(m))}>{fmtDelta(m.id, m.delta)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {(base.targetCt ?? null) !== (current.targetCt ?? null) && (
          <p className="mt-1 text-xs text-muted-foreground">
            {`Target CT: ${fmtS(base.targetCt)} → ${fmtS(current.targetCt)}`}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Cycle by operator</h3>
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-5 rounded-sm bg-neutral-400" aria-hidden="true" /> Before
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-5 rounded-sm bg-blue-600" aria-hidden="true" /> Now
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 border-l-[3px] border-dashed border-red-600" aria-hidden="true" /> Target CT (now)
          </span>
        </div>
        <ul className="space-y-1.5">
          {cmp.operators.map((o) => {
            const d = o.before !== null && o.after !== null ? o.after - o.before : null;
            return (
              <li key={o.id} className="flex items-center gap-3 text-xs">
                <span className="w-20 shrink-0 truncate font-medium" data-no-translate>
                  {o.label}
                </span>
                <div className="relative flex-1 space-y-0.5 border-l py-0.5">
                  {current.targetCt ? <div className="absolute inset-y-0 z-10 border-l-[3px] border-dashed border-red-600" style={{ left: pos(current.targetCt) }} /> : null}
                  <div className="h-2 rounded-r-sm bg-neutral-400" style={{ width: pos(o.before ?? 0) }} />
                  <div className="h-2 rounded-r-sm bg-blue-600" style={{ width: pos(o.after ?? 0) }} />
                </div>
                <span className="w-28 shrink-0 text-right tabular-nums" data-no-translate>
                  <span className="text-muted-foreground">{o.before === null ? "—" : fmtS(o.before)}</span> → <span className="font-semibold">{o.after === null ? "—" : fmtS(o.after)}</span>
                </span>
                <span className="w-16 shrink-0 text-right font-semibold tabular-nums text-muted-foreground" data-no-translate>
                  {d === null ? "" : Math.abs(d) < 0.05 ? "0" : `${sign(d)}${Math.abs(d).toFixed(1)} s`}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{`What changed in the work elements (${cmp.changes.length})`}</h3>
        {cmp.changes.length ? (
          <ul className="divide-y">
            {cmp.changes.map((c) => (
              <ChangeRow key={c.id} c={c} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No element was added, removed or changed.</p>
        )}
      </div>
    </section>
  );
}
