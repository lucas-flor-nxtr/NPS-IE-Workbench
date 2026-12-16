import { useEffect, useMemo, useState, type DragEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Eye, Lightbulb, Lock, RotateCcw, Wand2, Layers3, Plus, Redo2, Save, Trash2, Undo2, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import { canApprove, canEdit, plantLabel, useMe } from "@/lib/access";
import { canAddToDictionary, ensureInDictionary, useDictionary, useRefreshDictionary } from "@/lib/dictionary";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useAppShortcut, useShortcutScope } from "@/components/shortcut-provider";
import {
  ACTIVITY_TYPES,
  analyzeScenario,
  machineBlocks,
  moveElement,
  PROBLEM_TEXT,
  stackBlocks,
  uid,
  VALUE_CATEGORIES,
  type ActivityType,
  type ModelMode,
  type ValueCategory,
  type YamazumiData,
  recommend,
} from "@/lib/yamazumi-domain";
import { deleteYScenario, saveYScenario, useYScenario, yKey, yListKey, type YScenario } from "@/lib/yamazumi-store";
import { fmtPct, fmtS, Y_STATUS } from "@/lib/yamazumi-format";

const CAT_STYLE: Record<ValueCategory, { bg: string; label: string }> = {
  VA: { bg: "bg-emerald-500 text-white", label: "VA — value added" },
  NNVA: { bg: "bg-amber-400 text-neutral-900", label: "NNVA — necessary, no value" },
  NVA: { bg: "bg-primary text-white", label: "NVA — waste" },
};
const ACT_LABEL: Record<ActivityType, string> = { MANUAL: "Manual", MACHINE: "Machine", WALK: "Walk", WAIT: "Wait" };
const MODE_LABEL: Record<ModelMode, string> = { SINGLE: "Single model", OVERLAY: "Several models (overlay)", WEIGHTED_MIX: "Weighted mix" };
const REC_TONE = { critical: "border-l-primary", warning: "border-l-amber-500", info: "border-l-sky-500", ok: "border-l-emerald-500" } as const;
const CHART_H = 340;

export function YamazumiCenarioPage() {
  const { chave = "" } = useParams();
  const q = useYScenario(chave);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ConnectorErrorState error={q.error} connector="SharePoint" className="m-6 rounded-lg border py-6" />;
  if (!q.data) return <p className="p-6 text-sm">Scenario not found.</p>;
  return <Editor key={q.data.modified + q.data.key} initial={q.data} />;
}

function Editor({ initial }: { initial: YScenario }) {
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const dict = useDictionary(initial.plant);
  const refreshDict = useRefreshDictionary();
  const [s, setS] = useState<YScenario>(initial);
  const [past, setPast] = useState<YamazumiData[]>([]);
  const [future, setFuture] = useState<YamazumiData[]>([]);
  const [group, setGroup] = useState(false);
  const [viewIdx, setViewIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overOp, setOverOp] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editable = canEdit(me.data, s.plant) && s.status === "rascunho";
  const by = me.data?.name || me.data?.email || "";
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);
  const setUnsaved = useAppStore((x) => x.setUnsaved);
  useEffect(() => {
    setUnsaved(editable && dirty);
    return () => setUnsaved(false);
  }, [editable, dirty, setUnsaved]);

  const result = useMemo(() => analyzeScenario(s.data, s.targetCt), [s.data, s.targetCt]);
  const view = result.views[Math.min(viewIdx, Math.max(0, result.views.length - 1))];
  const a = view?.analysis;
  const models = (dict.data ?? []).filter((i) => i.kind === "modelo" && i.active);

  const setData = (f: (d: YamazumiData) => YamazumiData) => {
    setPast((p) => [...p.slice(-49), s.data]);
    setFuture([]);
    setS((x) => ({ ...x, data: f(structuredClone(x.data)) }));
  };
  // Mover elemento: salva no cenário se editável; senão só simula (com desfazer).
  const moveTo = (id: string, operatorId: string, beforeId: string | null) => {
    setPast((p) => [...p.slice(-49), s.data]);
    setFuture([]);
    setS((x) => ({ ...x, data: { ...x.data, elements: moveElement(x.data.elements, id, operatorId, beforeId) } }));
  };
  const recs = useMemo(() => recommend(s.data, s.targetCt), [s.data, s.targetCt]);
  const canReopen = canApprove(me.data, s.plant) && s.status !== "rascunho" && !!s.id;
  const reopen = async () => {
    const ok = await confirm({ title: "Back to Draft?", description: "The scenario becomes editable again. Simulated changes on screen are discarded.", confirmLabel: "Back to Draft" });
    if (!ok) return;
    try {
      const next = { ...initial, status: "rascunho" as const };
      await saveYScenario(next, by);
      toast.success("Scenario is a Draft again.");
      void qc.invalidateQueries({ queryKey: yListKey(s.plant) });
      await qc.invalidateQueries({ queryKey: yKey(s.key) });
      setS(next);
    } catch {
      toast.error("Could not save in SharePoint. Try again.");
    }
  };
  const readOnlyReason = editable
    ? null
    : !canEdit(me.data, s.plant)
      ? "You have view access to this plant, so you can simulate (drag blocks, change operators) but nothing is saved."
      : `This scenario is ${Y_STATUS[s.status].label}, so it is read-only. You can simulate changes, but nothing is saved.${canReopen ? " Use Back to Draft to edit it." : " Ask the plant lead or an admin to move it back to Draft."}`;
  const undo = () => {
    const prev = past.at(-1);
    if (!prev) return;
    setFuture((f) => [s.data, ...f]);
    setPast((p) => p.slice(0, -1));
    setS((x) => ({ ...x, data: prev }));
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setPast((p) => [...p, s.data]);
    setFuture((f) => f.slice(1));
    setS((x) => ({ ...x, data: next }));
  };
  // Ctrl+Z / Ctrl+Y valem quando o foco está no gráfico (não atrapalham os campos de texto).
  const chartScope = useShortcutScope("yamazumi-chart");
  useAppShortcut("mod+z", () => undo(), { scope: chartScope });
  useAppShortcut("mod+y", () => redo(), { scope: chartScope });

  const save = async () => {
    if (!s.name.trim()) return void toast.error("Give the scenario a name.");
    setSaving(true);
    try {
      await saveYScenario(s, by);
      if (canAddToDictionary(me.data, s.plant)) {
        const n = await ensureInDictionary(
          s.plant,
          [{ kind: "celula", name: s.cell }, ...s.data.models.map((m) => ({ kind: "modelo" as const, name: m.model }))],
          by,
        );
        if (n) toast.info(`${n} new item(s) added to Master data.`);
        void refreshDict(s.plant);
      }
      toast.success("Scenario saved.");
      setUnsaved(false);
      void qc.invalidateQueries({ queryKey: yListKey(s.plant) });
      void qc.invalidateQueries({ queryKey: yKey(s.key) });
    } catch {
      toast.error("Could not save in SharePoint. Try again.");
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!s.id) return;
    const ok = await confirm({ title: `Delete ${s.name}?`, description: "The draft and its work elements are deleted.", confirmLabel: "Delete", destructive: true });
    if (!ok) return;
    try {
      await deleteYScenario(s.id);
      setUnsaved(false);
      void qc.invalidateQueries({ queryKey: yListKey(s.plant) });
      navigate("/yamazumi");
    } catch {
      toast.error("Could not delete in SharePoint. Try again.");
    }
  };

  // ---------- gráfico ----------
  const maxCycle = Math.max(1, ...(a?.cycles.map((c) => c.total + 0) ?? [0]), s.targetCt ?? 0, ...(a ? s.data.operators.map((o) => machineBlocks(view.elements, o.id).reduce((t, e) => Math.max(t, e.seconds), 0)) : [0]));
  const scale = (CHART_H - 20) / (maxCycle * 1.08);
  const drop = (e: DragEvent, operatorId: string, beforeId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    const id = dragId ?? e.dataTransfer.getData("text/plain");
    setDragId(null);
    setOverOp(null);
    if (!id || id === beforeId) return;
    moveTo(id, operatorId, beforeId);
  };

  const modelNames = s.data.models.map((m) => m.model).filter(Boolean);
  const kpi = (label: string, value: string, hint?: string, tone?: string) => (
    <div className="rounded-xl border bg-card p-3 shadow-sm">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-semibold tabular-nums", tone)}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
  const bnLabel = a?.bottleneck ? s.data.operators[a.bottleneck.index]?.label : null;

  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-5 px-4 py-5 lg:px-6" id="conteudo">
      <datalist id="y-modelos">
        {models.map((m) => (
          <option key={m.id} value={m.name} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Link to="/yamazumi" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden="true" /> Yamazumi
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            <span data-no-translate>{s.name || "Untitled"}</span>
            <span className="text-sm font-normal text-muted-foreground">{`Rev. ${s.revision}`}</span>
            <Badge variant="outline" className={Y_STATUS[s.status].cls}>
              {Y_STATUS[s.status].label}
            </Badge>
            {!editable && (
              <Badge variant="secondary" className="gap-1">
                <Eye className="size-3" aria-hidden="true" /> Simulation — nothing is saved
              </Badge>
            )}
          </h1>
          <p className="text-sm text-muted-foreground" data-no-translate-en>
            {`Plant ${plantLabel(s.plant)} · ${s.cell}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={undo} disabled={!past.length} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)">
            <Undo2 aria-hidden="true" />
          </Button>
          <Button variant="outline" size="sm" onClick={redo} disabled={!future.length} aria-label="Redo (Ctrl+Y)" title="Redo (Ctrl+Y)">
            <Redo2 aria-hidden="true" />
          </Button>
          {editable && s.id && (
            <Button variant="outline" onClick={() => void remove()}>
              <Trash2 aria-hidden="true" /> Delete
            </Button>
          )}
          {editable ? (
            <Button onClick={() => void save()} disabled={saving || !dirty}>
              <Save aria-hidden="true" /> {saving ? "Saving…" : dirty ? "Save" : "Saved"}
            </Button>
          ) : (
            dirty && (
              <Button variant="outline" onClick={() => setS(initial)}>
                Reset simulation
              </Button>
            )
          )}
        </div>
      </div>

      {readOnlyReason && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="flex items-center gap-2">
            <Lock className="size-4 shrink-0" aria-hidden="true" /> {readOnlyReason}
          </p>
          {canReopen && (
            <Button size="sm" variant="outline" onClick={() => void reopen()}>
              <RotateCcw aria-hidden="true" /> Back to Draft
            </Button>
          )}
        </div>
      )}

      {result.problem ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {PROBLEM_TEXT[result.problem]}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpi("Scenario CT", fmtS(result.ct?.ctSeconds), result.views.length > 1 && result.ct ? `Defined by ${result.views[result.ct.viewIndex].label}` : undefined)}
        {kpi("Bottleneck", bnLabel ?? "—", a?.bottleneck ? fmtS(a.bottleneck.ctSeconds) : undefined)}
        {kpi("Work content", fmtS(a?.totalContent), `${s.data.operators.length} operators`)}
        {kpi("Balance efficiency", fmtPct(a?.efficiency), a?.loss != null ? `Loss ${fmtPct(a.loss)}` : undefined)}
        {kpi("Value added", fmtPct(a?.valueAddedShare))}
        {kpi(
          "Target CT",
          s.targetCt ? fmtS(s.targetCt) : "—",
          a?.reduction ? `Min. ${a.reduction.minOperators} operators · ${a.reduction.opportunity ? `−${a.reduction.opportunity} possible` : "no reduction"}` : "Set a target to see the minimum",
          a?.reduction ? (a.reduction.meetsTarget ? "text-emerald-700" : "text-primary") : undefined,
        )}
      </div>

      <section className="rounded-xl border bg-card p-4 shadow-sm" aria-label="Yamazumi chart" tabIndex={-1} {...chartScope.bindings}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold">Yamazumi chart</h2>
            {result.views.length > 1 && (
              <NativeSelect aria-label="Model shown" value={String(viewIdx)} onChange={(e) => setViewIdx(Number(e.target.value))} className="w-44">
                {result.views.map((v, i) => (
                  <NativeSelectOption key={v.key} value={String(i)}>
                    {v.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={group} onCheckedChange={setGroup} /> <Layers3 className="size-4 text-muted-foreground" aria-hidden="true" /> Group by category
            </label>
          </div>
          <ul className="flex flex-wrap items-center gap-3 text-xs">
            {VALUE_CATEGORIES.map((c) => (
              <li key={c} className="flex items-center gap-1.5">
                <span className={cn("size-3 rounded-sm", CAT_STYLE[c].bg)} aria-hidden="true" /> {CAT_STYLE[c].label}
              </li>
            ))}
            <li className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm border-2 border-dashed border-neutral-400" aria-hidden="true" /> Machine (outside the cycle)
            </li>
          </ul>
        </div>
        {!view ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Add models and work elements to see the chart.</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">Drag a block onto any part of an operator column, or onto another block to place it before it. You can also use the Operator column in the table. Click a block to find it in the table.</p>
            <div className="relative overflow-x-auto">
              <div className="relative flex min-w-fit items-end gap-4 border-b border-l pl-12" style={{ height: CHART_H }}>
                {[0.25, 0.5, 0.75, 1].map((f) => (
                  <div key={f} className="pointer-events-none absolute left-0 w-full border-t border-dashed border-neutral-200" style={{ bottom: f * maxCycle * scale }}>
                    <span className="absolute -top-2 left-0 w-10 text-right text-[10px] text-muted-foreground tabular-nums">{Math.round(f * maxCycle)}</span>
                  </div>
                ))}
                {s.targetCt ? (
                  <div className="pointer-events-none absolute left-0 z-10 w-full border-t-2 border-dashed border-primary" style={{ bottom: s.targetCt * scale }}>
                    <span className="absolute -top-5 right-0 rounded bg-primary px-1.5 text-[10px] font-semibold text-white">{`Target ${fmtS(s.targetCt)}`}</span>
                  </div>
                ) : null}
                {s.data.operators.map((o, i) => {
                  const blocks = stackBlocks(view.elements, o.id, group);
                  const mach = machineBlocks(view.elements, o.id);
                  const cyc = a?.cycles[i]?.total ?? 0;
                  const isBn = a?.bottleneck?.index === i && cyc > 0;
                  return (
                    <div
                      key={o.id}
                      className={cn("flex h-full flex-col items-center justify-end rounded-t-md px-1", dragId && "bg-neutral-50", overOp === o.id && "bg-primary/10 outline-2 outline-dashed outline-primary/50")}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (overOp !== o.id) setOverOp(o.id);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverOp(null);
                      }}
                      onDrop={(e) => drop(e, o.id, null)}
                    >
                      <span className={cn("mb-1 text-xs font-semibold tabular-nums", isBn && "text-primary")}>{fmtS(cyc)}</span>
                      <div className="flex items-end gap-1">
                        <div
                          className={cn("flex w-20 flex-col-reverse rounded-t-md outline-offset-2", dragId && "outline-2 outline-dashed outline-neutral-300", isBn && "ring-2 ring-primary/60")}
                          style={{ minHeight: 24 }}
                        >
                          {blocks.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              draggable
                              onDragStart={(e) => {
                                setDragId(b.id);
                                e.dataTransfer.setData("text/plain", b.id);
                                e.dataTransfer.effectAllowed = "move";
                              }}
                              onDragEnd={() => {
                                setDragId(null);
                                setOverOp(null);
                              }}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => drop(e, o.id, b.id)}
                              onClick={() => {
                                setSelected(b.id);
                                document.getElementById(`el-${b.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
                              }}
                              title={`${b.name} · ${fmtS(b.seconds)} · ${b.valueCategory}`}
                              className={cn(
                                "w-full cursor-grab overflow-hidden border-t border-white/70 px-1 text-left text-[10px] leading-tight active:cursor-grabbing",
                                CAT_STYLE[b.valueCategory].bg,
                                selected === b.id && "ring-2 ring-neutral-900 ring-inset",
                                dragId === b.id && "opacity-40",
                              )}
                              style={{ height: Math.max(3, b.seconds * scale) }}
                            >
                              {b.seconds * scale >= 14 && <span className="block truncate" data-no-translate>{b.name}</span>}
                            </button>
                          ))}
                        </div>
                        {mach.length > 0 && (
                          <div className="flex w-6 flex-col-reverse gap-0.5">
                            {mach.map((m) => (
                              <div
                                key={m.id}
                                title={`${m.name} · ${fmtS(m.seconds)} · machine`}
                                className="rounded-sm border-2 border-dashed border-neutral-400 bg-neutral-50"
                                style={{ height: Math.max(3, m.seconds * scale) }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-4 pl-12">
                {s.data.operators.map((o, i) => (
                  <span key={o.id} className={cn("w-20 pt-1 text-center text-xs font-medium", a?.bottleneck?.index === i && "text-primary")} data-no-translate>
                    {o.label}
                  </span>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      {recs.length > 0 && (
        <section className="rounded-xl border bg-card p-4 shadow-sm" aria-label="Improvement recommendations">
          <div className="mb-3 flex items-center gap-2">
            <Lightbulb className="size-5 text-primary" aria-hidden="true" />
            <h2 className="font-semibold">What to improve in this scenario</h2>
          </div>
          <ul className="grid gap-2 lg:grid-cols-2">
            {recs.map((r) => (
              <li key={r.id} className={cn("flex flex-col gap-2 rounded-lg border-l-4 bg-muted/30 p-3 text-sm", REC_TONE[r.tone])}>
                <p className="font-medium" data-no-translate-en>{r.title}</p>
                {r.detail && <p className="text-muted-foreground" data-no-translate-en>{r.detail}</p>}
                {r.move && (
                  <div>
                    <Button size="sm" variant="outline" onClick={() => moveTo(r.move!.elementId, r.move!.toOperatorId, null)}>
                      <Wand2 aria-hidden="true" /> {editable ? "Apply suggestion" : "Simulate suggestion"}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Calculated from this scenario's times. Applying a suggestion can be undone (Ctrl+Z).</p>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[22rem_1fr]">
        <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm" aria-label="Scenario settings">
          <h2 className="font-semibold">Scenario</h2>
          <fieldset disabled={!editable} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ys-nome">Name</Label>
              <Input id="ys-nome" value={s.name} maxLength={120} onChange={(e) => setS({ ...s, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ys-desc">Description</Label>
              <Textarea id="ys-desc" rows={2} value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ys-alvo">Target CT (s, optional)</Label>
              <Input
                id="ys-alvo"
                inputMode="decimal"
                className="w-32"
                value={s.targetCt ?? ""}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(",", "."));
                  setS({ ...s, targetCt: e.target.value.trim() && v > 0 ? v : null });
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ys-modo">Models</Label>
              <NativeSelect
                id="ys-modo"
                value={s.data.modelMode}
                className="w-full"
                onChange={(e) => setData((d) => ({ ...d, modelMode: e.target.value as ModelMode }))}
              >
                {(Object.keys(MODE_LABEL) as ModelMode[]).map((m) => (
                  <NativeSelectOption key={m} value={m}>
                    {MODE_LABEL[m]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <ul className="space-y-2 pt-1">
                {s.data.models.map((m, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <Input
                      aria-label={`Model ${i + 1}`}
                      list="y-modelos"
                      autoComplete="off"
                      value={m.model}
                      placeholder="Model"
                      onChange={(e) => {
                        const old = m.model;
                        const name = e.target.value;
                        setData((d) => {
                          d.models[i].model = name;
                          for (const el of d.elements)
                            if (old && el.times[old] != null) {
                              el.times[name] = el.times[old];
                              delete el.times[old];
                            }
                          return d;
                        });
                      }}
                    />
                    {s.data.modelMode === "WEIGHTED_MIX" && (
                      <span className="flex items-center gap-1">
                        <Input
                          aria-label={`Mix of ${m.model}`}
                          inputMode="decimal"
                          className="w-16 text-right"
                          value={m.mixPercent}
                          onChange={(e) => setData((d) => ((d.models[i].mixPercent = Number(e.target.value.replace(",", ".")) || 0), d))}
                        />
                        %
                      </span>
                    )}
                    <Button variant="ghost" size="sm" aria-label={`Remove model ${m.model}`} onClick={() => setData((d) => (d.models.splice(i, 1), d))}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
              <Button variant="outline" size="sm" onClick={() => setData((d) => (d.models.push({ model: "", mixPercent: d.models.length ? 0 : 100 }), d))}>
                <Plus aria-hidden="true" /> Add model
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label>Operators</Label>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={s.data.operators.length <= 1}
                  onClick={() =>
                    setData((d) => {
                      const last = d.operators.pop()!;
                      const prev = d.operators.at(-1)!;
                      d.elements = d.elements.map((e) => (e.operatorId === last.id ? { ...e, operatorId: prev.id } : e));
                      return d;
                    })
                  }
                >
                  <UserMinus aria-hidden="true" /> Remove
                </Button>
                <span className="w-8 text-center font-semibold tabular-nums">{s.data.operators.length}</span>
                <Button variant="outline" size="sm" onClick={() => setData((d) => (d.operators.push({ id: uid(), label: `Op ${d.operators.length + 1}` }), d))}>
                  <UserPlus aria-hidden="true" /> Add
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Removing the last operator moves its elements to the previous one.</p>
            </div>
          </fieldset>
        </section>

        <section className="min-w-0 rounded-xl border bg-card p-4 shadow-sm" aria-label="Work elements">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-semibold">Work elements</h2>
            {editable && (
              <Button
                size="sm"
                onClick={() =>
                  setData((d) => {
                    const id = uid();
                    d.elements.push({ id, operatorId: d.operators.at(-1)!.id, name: "", valueCategory: "VA", activityType: "MANUAL", times: {} });
                    setSelected(id);
                    return d;
                  })
                }
              >
                <Plus aria-hidden="true" /> Add element
              </Button>
            )}
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Operator</TableHead>
                  <TableHead scope="col">Element</TableHead>
                  <TableHead scope="col">Category</TableHead>
                  <TableHead scope="col">Activity</TableHead>
                  {modelNames.map((m) => (
                    <TableHead key={m} scope="col" className="text-right" data-no-translate>
                      {`${m} (s)`}
                    </TableHead>
                  ))}
                  {editable && (
                    <TableHead scope="col">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.data.elements.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5 + modelNames.length} className="py-6 text-center text-sm text-muted-foreground">
                      No work elements yet.
                    </TableCell>
                  </TableRow>
                )}
                {s.data.elements.map((el, i) => (
                  <TableRow key={el.id} id={`el-${el.id}`} className={cn(selected === el.id && "bg-accent/60")} onClick={() => setSelected(el.id)}>
                    <TableCell>
                      <NativeSelect
                        aria-label="Move to operator"
                        value={el.operatorId}
                        className="w-24"
                        onChange={(e) => moveTo(el.id, e.target.value, null)}
                      >
                        {s.data.operators.map((o) => (
                          <NativeSelectOption key={o.id} value={o.id}>
                            {o.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <Input aria-label="Element name" disabled={!editable} value={el.name} className="h-8 min-w-48" onChange={(e) => setData((d) => ((d.elements[i].name = e.target.value), d))} />
                    </TableCell>
                    <TableCell>
                      <NativeSelect aria-label="Category" disabled={!editable} value={el.valueCategory} className="w-24" onChange={(e) => setData((d) => ((d.elements[i].valueCategory = e.target.value as ValueCategory), d))}>
                        {VALUE_CATEGORIES.map((c) => (
                          <NativeSelectOption key={c} value={c}>
                            {c}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <NativeSelect aria-label="Activity" disabled={!editable} value={el.activityType} className="w-28" onChange={(e) => setData((d) => ((d.elements[i].activityType = e.target.value as ActivityType), d))}>
                        {ACTIVITY_TYPES.map((t) => (
                          <NativeSelectOption key={t} value={t}>
                            {ACT_LABEL[t]}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    {modelNames.map((m) => (
                      <TableCell key={m} className="text-right">
                        <Input
                          aria-label={`Time for ${m}`}
                          disabled={!editable}
                          inputMode="decimal"
                          className="ml-auto h-8 w-20 text-right tabular-nums"
                          value={el.times[m] ?? ""}
                          onChange={(e) =>
                            setData((d) => {
                              const v = Number(e.target.value.replace(",", "."));
                              if (e.target.value.trim() === "" || !(v >= 0)) delete d.elements[i].times[m];
                              else d.elements[i].times[m] = v;
                              return d;
                            })
                          }
                        />
                      </TableCell>
                    ))}
                    {editable && (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" aria-label={`Remove ${el.name || "element"}`} onClick={() => setData((d) => (d.elements.splice(i, 1), d))}>
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Empty time = the element does not apply to that model. Machine time is shown beside the bar and does not count in the operator cycle.</p>
        </section>
      </div>
    </div>
  );
}
