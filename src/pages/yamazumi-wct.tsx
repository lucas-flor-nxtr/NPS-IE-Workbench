import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Minus, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NamePicker } from "@/components/name-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ACTIVITY_TYPES, VALUE_CATEGORIES, type ActivityType, type Operator, type ValueCategory, type View, type ViewElement } from "@/lib/yamazumi-domain";
import { machineBalance, wctForOperator, type MachineBalance, type WctResult, type WctRow } from "@/lib/yamazumi-wct";
import { fmtPct, fmtS } from "@/lib/yamazumi-format";

const ACT_LABEL: Record<ActivityType, string> = { MANUAL: "Manual", MACHINE: "Machine", WALK: "Walk", WAIT: "Wait" };
const ALL = "all";

// Zigzag vermelho (caminhada/espera), como no modelo em Excel.
const ZIGZAG = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='8' height='12'><polyline points='0,9 2,3 6,9 8,3' fill='none' stroke='#dc2626' stroke-width='1.4'/></svg>",
)}")`;
const BAR_STYLE: Record<ActivityType, { cls: string; style?: CSSProperties }> = {
  MANUAL: { cls: "top-[7px] bottom-[7px] bg-blue-600" },
  MACHINE: { cls: "top-1/2 h-[4px] -translate-y-1/2 border-y-4 border-dashed border-green-500" },
  WALK: { cls: "inset-y-[5px]", style: { backgroundImage: ZIGZAG, backgroundRepeat: "repeat-x", backgroundPosition: "center" } },
  WAIT: { cls: "inset-y-[5px]", style: { backgroundImage: ZIGZAG, backgroundRepeat: "repeat-x", backgroundPosition: "center" } },
};

/** Passo da grade fina e do número do eixo, para o eixo caber em ~10 números. */
const MAJOR_STEPS = [1, 2, 5, 10, 20, 30, 50, 100, 200, 500, 1000];
function gridSteps(max: number) {
  const major = MAJOR_STEPS.find((s) => max / s <= 12) ?? 1000;
  const minor = major >= 10 ? major / 5 : major >= 5 ? 1 : major / 2 >= 1 ? major / 2 : major;
  return { major, minor };
}
const gridBg = (max: number, major: number, minor: number): CSSProperties => {
  const line = (c: string, step: number) => `repeating-linear-gradient(90deg, ${c} 0, ${c} 1px, transparent 1px, transparent ${(step / max) * 100}%)`;
  return { backgroundImage: `${line("#737373", major)}, ${line("#d4d4d4", minor)}` };
};

export interface WctPatch {
  name?: string;
  activityType?: ActivityType;
  valueCategory?: ValueCategory;
  machine?: string;
  /** segundos no modelo exibido; null = o elemento não se aplica a esse modelo */
  seconds?: number | null;
}
/** Edição rápida a partir da tabela/barras; as funções gravam no cenário (com desfazer). */
export interface WctEdit {
  editable: boolean;
  /** modelo cujo tempo é editado; null na visão de mix ponderado (tempos calculados) */
  timeModel: string | null;
  /** máquinas/estações para escolher (Cadastros + nomes novos do cenário) */
  machineOptions: string[];
  patch: (id: string, p: WctPatch) => void;
  moveToOperator: (id: string, operatorId: string) => void;
  reorder: (id: string, dir: -1 | 1) => void;
  remove: (id: string) => void;
}

function TimeField({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft((d) => (Number(d.replace(",", ".")) === value ? d : String(value)));
  }, [value]);
  return (
    <Input
      id="wct-time"
      inputMode="decimal"
      disabled={disabled}
      className="h-8 w-20 text-right tabular-nums"
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = Number(e.target.value.replace(",", "."));
        if (e.target.value.trim() !== "" && v > 0) onCommit(v);
      }}
    />
  );
}

/** Painel fixo no pé da aba: o que há no elemento tocado e campos para mudar na hora. */
function ElementEditor({ el, row, opLabel, operators, edit, onClose }: { el: ViewElement; row: WctRow; opLabel: string; operators: Operator[]; edit: WctEdit; onClose: () => void }) {
  const dis = !edit.editable;
  const timeDis = dis || edit.timeModel == null;
  const step = (d: number) => edit.patch(el.id, { seconds: Math.max(0.5, Math.round((el.seconds + d) * 10) / 10) });
  return (
    <div role="region" aria-label="Selected element" className="sticky bottom-3 z-30 space-y-3 rounded-xl border-2 border-primary/40 bg-card p-3 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
          <span className="font-semibold" data-no-translate>{`${opLabel} · #${row.no}`}</span>
          <span className="text-muted-foreground tabular-nums">{`${fmtS(row.start)} → ${fmtS(row.end)}`}</span>
        </p>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="sm" disabled={dis} aria-label="Move earlier" title="Move earlier" onClick={() => edit.reorder(el.id, -1)}>
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={dis} aria-label="Move later" title="Move later" onClick={() => edit.reorder(el.id, 1)}>
            <ArrowDown aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={dis}
            aria-label="Remove element"
            title="Remove element"
            onClick={() => {
              edit.remove(el.id);
              onClose();
            }}
          >
            <Trash2 aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="sm" aria-label="Close" title="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1 space-y-1">
          <Label htmlFor="wct-name" className="text-xs">Work element</Label>
          <Input id="wct-name" disabled={dis} value={el.name} className="h-8" onChange={(e) => edit.patch(el.id, { name: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="wct-type" className="text-xs">Type</Label>
          <NativeSelect id="wct-type" disabled={dis} value={el.activityType} className="w-28" onChange={(e) => edit.patch(el.id, { activityType: e.target.value as ActivityType })}>
            {ACTIVITY_TYPES.map((t) => (
              <NativeSelectOption key={t} value={t}>
                {ACT_LABEL[t]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="wct-cat" className="text-xs">Category</Label>
          <NativeSelect id="wct-cat" disabled={dis} value={el.valueCategory} className="w-24" onChange={(e) => edit.patch(el.id, { valueCategory: e.target.value as ValueCategory })}>
            {VALUE_CATEGORIES.map((c) => (
              <NativeSelectOption key={c} value={c}>
                {c}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="wct-machine" className="text-xs">Machine / Station</Label>
          <NamePicker id="wct-machine" disabled={dis} value={el.machine ?? ""} options={edit.machineOptions} className="h-8 w-44" onChange={(v) => edit.patch(el.id, { machine: v })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="wct-op" className="text-xs">Operator</Label>
          <NativeSelect id="wct-op" value={el.operatorId} className="w-24" onChange={(e) => edit.moveToOperator(el.id, e.target.value)}>
            {operators.map((o) => (
              <NativeSelectOption key={o.id} value={o.id}>
                {o.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="wct-time" className="text-xs">Time (s)</Label>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="sm" disabled={timeDis} aria-label="Less 1 second" title="−1 s" onClick={() => step(-1)}>
              <Minus aria-hidden="true" />
            </Button>
            <TimeField value={el.seconds} disabled={timeDis} onCommit={(v) => edit.patch(el.id, { seconds: v })} />
            <Button type="button" variant="outline" size="sm" disabled={timeDis} aria-label="More 1 second" title="+1 s" onClick={() => step(1)}>
              <Plus aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
      {edit.timeModel == null && <p className="text-xs text-muted-foreground">Weighted mix times are calculated. Choose a single model above to edit the time.</p>}
      {dis && <p className="text-xs text-muted-foreground">Read-only scenario: you can only change the operator, as a simulation.</p>}
    </div>
  );
}

interface Props {
  edit: WctEdit;
  title: string;
  cell: string;
  views: View[];
  operators: Operator[];
  targetCt: number | null;
  viewIdx: number;
  setViewIdx: (i: number) => void;
}

const COLS = ["w-9", "w-32", "w-56", "w-20", "w-[4.5rem]", "w-[4.5rem]", "w-[4.5rem]", "w-[4.5rem]", "w-[4.5rem]"];
const num = (v: number) => (v > 0 ? v.toFixed(1) : "");

const machineColor = (m: string, i: number) => (m === "" ? "#a3a3a3" : `hsl(${Math.round((i * 137.5) % 360)} 55% 48%)`);

/** Balanceamento dos operadores por máquina/estação: barras empilhadas, uma por operador, com a linha de takt. */
function BalanceChart({ bal, takt, axisMax, majors, bg }: { bal: MachineBalance; takt: number; axisMax: number; majors: number[]; bg: CSSProperties }) {
  const pos = (v: number) => `${(v / axisMax) * 100}%`;
  const used = bal.machines.filter((m) => bal.rows.some((r) => r.byMachine[m]));
  if (!used.length) return null;
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Operator balance by machine / station</h3>
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {used.map((m) => (
            <li key={m || "none"} className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm" style={{ background: machineColor(m, bal.machines.indexOf(m)) }} aria-hidden="true" />
              {m === "" ? <span>No machine</span> : <span data-no-translate>{m}</span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[40rem]">
          <div className="flex">
            <div className="w-20 shrink-0" />
            <div className="relative h-5 flex-1" data-no-translate>
              {majors.map((t) => (
                <span key={t} className="absolute top-0 -translate-x-1/2 text-[10px] font-semibold tabular-nums" style={{ left: pos(t) }}>
                  {t}
                </span>
              ))}
            </div>
            <div className="w-16 shrink-0" />
          </div>
          {bal.rows.map((r) => (
            <div key={r.operatorId} className="flex items-center">
              <span className="w-20 shrink-0 truncate pr-2 text-xs font-medium" data-no-translate>
                {r.label}
              </span>
              <div className="relative h-8 flex-1 border-l" style={bg}>
                <div className="absolute inset-y-0 z-10 border-l-[3px] border-dashed border-red-600" style={{ left: pos(takt) }} />
                <div className="absolute inset-y-1 left-0 flex" style={{ width: pos(r.total) }}>
                  {used.map((m) => {
                    const v = r.byMachine[m] ?? 0;
                    return v > 0 ? (
                      <div
                        key={m || "none"}
                        title={`${m || "No machine"} · ${fmtS(v)}`}
                        className="flex items-center justify-center overflow-hidden border-r border-white/70 text-[10px] font-medium text-white"
                        style={{ flex: `${v} 1 0`, background: machineColor(m, bal.machines.indexOf(m)) }}
                      />
                    ) : null;
                  })}
                </div>
              </div>
              <span className="w-16 shrink-0 pl-2 text-right text-xs font-semibold tabular-nums">{fmtS(r.total)}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Operator time (manual + walk + wait) split by the machine or station where it happens. Machine run time is not included.</p>
    </div>
  );
}

/** Work Combination Table: todos os operadores (ou um), um modelo por vez, a partir dos dados do Yamazumi. */
export function WctPanel({ edit, title, cell, views, operators, targetCt, viewIdx, setViewIdx }: Props) {
  const [shown, setShown] = useState(ALL);
  const [selId, setSelId] = useState<string | null>(null);
  const view = views[Math.min(viewIdx, Math.max(0, views.length - 1))];
  const all = useMemo(
    () => (view ? operators.map((o) => ({ op: o, w: wctForOperator(view.elements, operators, o.id, targetCt) })) : []),
    [view, operators, targetCt],
  );

  if (!view || !all.length) return <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">Add models and work elements to see the Work Combination Table.</p>;

  const balance = machineBalance(view.elements, operators);
  const ref: WctResult = all[0].w;
  const takt = ref.takt;
  const axisMax = Math.max(takt, ...all.map((x) => x.w.cycle), 1) * 1.03;
  const { major, minor } = gridSteps(axisMax);
  const majors: number[] = [];
  for (let t = 0; t <= axisMax + 1e-9; t += major) majors.push(t);
  const pos = (v: number) => `${(v / axisMax) * 100}%`;
  const bg = gridBg(axisMax, major, minor);
  const list = shown === ALL ? all : all.filter((x) => x.op.id === shown);
  const over = all.filter((x) => x.w.overTakt);
  const selEl = selId ? view.elements.find((e) => e.id === selId) : undefined;
  const selFound = selEl ? all.flatMap((x) => x.w.rows.map((r) => ({ r, op: x.op }))).find((x) => x.r.id === selEl.id) : undefined;

  const field = (label: string, value: string) => (
    <div className="border-r border-b px-3 py-1.5 last:border-r-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-semibold tabular-nums" data-no-translate>
        {value}
      </p>
    </div>
  );
  const bars = (r: WctRow) =>
    r.segments.map((g, i) => (
      <div
        key={i}
        title={`${r.name || "Element"} · ${ACT_LABEL[r.activityType]} · ${fmtS(r.seconds)} (${fmtS(r.start)} → ${fmtS(r.end)})`}
        className={cn("absolute", BAR_STYLE[r.activityType].cls, selId === r.id && "outline-2 outline-offset-2 outline-primary")}
        style={{ left: pos(g.from), width: `max(2px, calc(${pos(g.to)} - ${pos(g.from)}))`, ...BAR_STYLE[r.activityType].style }}
      />
    ));

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm" aria-label="Work Combination Table">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">Work Combination Table</h2>
          <NativeSelect aria-label="Operators shown" value={shown} onChange={(e) => setShown(e.target.value)} className="w-40">
            <NativeSelectOption value={ALL}>All operators</NativeSelectOption>
            {operators.map((o) => (
              <NativeSelectOption key={o.id} value={o.id}>
                {o.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {views.length > 1 && (
            <NativeSelect aria-label="Model shown" value={String(viewIdx)} onChange={(e) => setViewIdx(Number(e.target.value))} className="w-44">
              {views.map((v, i) => (
                <NativeSelectOption key={v.key} value={String(i)}>
                  {v.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </div>
        <ul className="flex flex-wrap items-center gap-4 text-xs">
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-5 bg-blue-600" aria-hidden="true" /> Manual
          </li>
          <li className="flex items-center gap-1.5">
            <span className="w-5 border-t-4 border-dashed border-green-500" aria-hidden="true" /> Machine
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-5" style={{ backgroundImage: ZIGZAG, backgroundRepeat: "repeat-x", backgroundPosition: "center" }} aria-hidden="true" /> Walk / Wait
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-3.5 border-l-[3px] border-dashed border-red-600" aria-hidden="true" /> Takt
          </li>
        </ul>
      </div>

      <div className="grid grid-cols-2 overflow-hidden rounded-md border-t border-l bg-muted/30 sm:grid-cols-3 lg:grid-cols-6">
        {field("Process", title || "—")}
        {field("Cell", cell || "—")}
        {field("Model", view.label)}
        {field("Takt time", fmtS(takt))}
        {field("Max operator CT", fmtS(ref.maxCycle))}
        {field("Design CT (target)", targetCt ? fmtS(targetCt) : "—")}
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">{ref.taktFromTarget ? "Takt = the scenario target CT." : "No target CT set: takt = the longest operator cycle."}</p>

      {over.length > 0 && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          {`Takt time (${fmtS(takt)}) is less than the cycle of: ${over.map((x) => x.op.label).join(", ")}`}
        </p>
      )}

      <div className="space-y-5 overflow-x-auto">
        {list.map(({ op, w }) => (
          <div key={op.id} className="min-w-[56rem] overflow-hidden rounded-md border">
            <div className={cn("flex flex-wrap items-center gap-x-6 gap-y-1 px-3 py-1.5 text-sm text-white", w.overTakt ? "bg-primary" : "bg-neutral-800")}>
              <span className="text-base font-semibold" data-no-translate>
                {op.label}
              </span>
              <span className="flex items-baseline gap-1.5">
                <span className="text-xs opacity-80">Cycle</span>
                <span className="font-semibold tabular-nums">{fmtS(w.cycle)}</span>
              </span>
              <span className="flex items-baseline gap-1.5">
                <span className="text-xs opacity-80">Load</span>
                <span className="font-semibold tabular-nums">{takt > 0 ? fmtPct(w.cycle / takt) : "—"}</span>
              </span>
              <span className="flex items-baseline gap-1.5">
                <span className="text-xs opacity-80">{w.overTakt ? "Over takt by" : "Free time"}</span>
                <span className="font-semibold tabular-nums">{fmtS(Math.abs(takt - w.cycle))}</span>
              </span>
            </div>
            {w.rows.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">This operator has no work elements with time for this model.</p>
            ) : (
              <Table className="table-fixed text-xs">
                <colgroup>
                  {COLS.map((c, i) => (
                    <col key={i} className={c} />
                  ))}
                  <col />
                </colgroup>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead scope="col" className="h-8 px-2">
                      #
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2">
                      Machine / Station
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2">
                      Work element
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2">
                      Type
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2 text-right">
                      Manual
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2 text-right">
                      Machine
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2 text-right">
                      Walk
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2 text-right">
                      Wait
                    </TableHead>
                    <TableHead scope="col" className="h-8 px-2 text-right">
                      Clock
                    </TableHead>
                    <TableHead scope="col" className="h-8 border-l p-0">
                      <div className="relative h-8" data-no-translate>
                        {majors.map((t) => (
                          <span key={t} className="absolute top-2 -translate-x-1/2 text-[10px] font-semibold tabular-nums" style={{ left: pos(t) }}>
                            {t}
                          </span>
                        ))}
                      </div>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {w.rows.map((r) => (
                    <TableRow key={r.id} className={cn("h-7 cursor-pointer", selId === r.id && "bg-primary/10 hover:bg-primary/10")} onClick={() => setSelId(selId === r.id ? null : r.id)}>
                      <TableCell className="px-2 py-0 tabular-nums text-muted-foreground">{r.no}</TableCell>
                      <TableCell className="truncate px-2 py-0" data-no-translate>
                        {r.machine || "—"}
                      </TableCell>
                      <TableCell className="truncate px-2 py-0" data-no-translate title={r.name}>
                        <button type="button" className="max-w-full truncate text-left focus-visible:underline" aria-pressed={selId === r.id}>
                          {r.name || "—"}
                        </button>
                      </TableCell>
                      <TableCell className="px-2 py-0">{ACT_LABEL[r.activityType]}</TableCell>
                      <TableCell className="px-2 py-0 text-right tabular-nums">{r.activityType === "MANUAL" ? num(r.seconds) : ""}</TableCell>
                      <TableCell className="px-2 py-0 text-right tabular-nums">{r.activityType === "MACHINE" ? num(r.seconds) : ""}</TableCell>
                      <TableCell className="px-2 py-0 text-right tabular-nums">{r.activityType === "WALK" ? num(r.seconds) : ""}</TableCell>
                      <TableCell className="px-2 py-0 text-right tabular-nums">{r.activityType === "WAIT" ? num(r.seconds) : ""}</TableCell>
                      <TableCell className="px-2 py-0 text-right tabular-nums text-muted-foreground">{r.activityType === "MACHINE" ? "" : r.end.toFixed(1)}</TableCell>
                      <TableCell className="relative border-l p-0" style={bg}>
                        <div className="relative h-7">
                          <div className="absolute inset-y-0 z-10 border-l-[3px] border-dashed border-red-600" style={{ left: pos(takt) }} />
                          {bars(r)}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-semibold hover:bg-muted/50">
                    <TableCell colSpan={4} className="px-2 py-1">
                      Operator cycle (manual + walk + wait)
                    </TableCell>
                    <TableCell className="px-2 py-1 text-right tabular-nums">{num(w.manual)}</TableCell>
                    <TableCell className="px-2 py-1 text-right tabular-nums text-muted-foreground">{num(w.machine)}</TableCell>
                    <TableCell className="px-2 py-1 text-right tabular-nums">{num(w.walk)}</TableCell>
                    <TableCell className="px-2 py-1 text-right tabular-nums">{num(w.wait)}</TableCell>
                    <TableCell className="px-2 py-1 text-right tabular-nums">{w.cycle.toFixed(1)}</TableCell>
                    <TableCell className="border-l" />
                  </TableRow>
                </TableBody>
              </Table>
            )}
          </div>
        ))}
      </div>
      {selEl && selFound ? (
        <ElementEditor el={selEl} row={selFound.r} opLabel={selFound.op.label} operators={operators} edit={edit} onClose={() => setSelId(null)} />
      ) : (
        <p className="text-xs text-muted-foreground">Tap a bar or a row to see what is in it and change it right there.</p>
      )}
      <BalanceChart bal={balance} takt={takt} axisMax={axisMax} majors={majors} bg={bg} />
      <p className="text-xs text-muted-foreground">
        A machine element starts when the previous element of the same operator ends, and the operator moves on to the next element. Insert a Wait element if the operator has to wait for the machine. A machine bar that passes the takt continues from the start of the cycle.
      </p>
    </section>
  );
}
