import { Fragment, useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, CircleHelp, CloudUpload, Layers, Minus, Plus, Trash2, TriangleAlert, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { canAddToDictionary, ensureInDictionary, useDictionary, useRefreshDictionary, type DictKind } from "@/lib/dictionary";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Continuation } from "@/components/paged-list";
import { ConnectorErrorState, EmptyState, LoadingState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import { FlowChart } from "@/pages/dimensionamento-flowchart";
import { parseWipSeed } from "@/lib/plant-flow-graph";
import { useAppStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  bufferCode,
  fmt0,
  fmt1,
  fmt2,
  fmtH,
  fmtMin,
  fmtPct,
  plural,
  setupCost,
  type Priority,
  type Recommendation,
  type RecTarget,
  type Scenario,
} from "@/lib/buffer-engine";
import { analyzeFlow, CURVE_POINTS, demandDivisor, machineRate, type BufferPlan, type FlowAnalysis, type MachinePlan, type MachineStatus } from "@/lib/flow-engine";
import { recommendFlow } from "@/lib/flow-recommend";
import { asStatus, canApprove, canEdit, editPlants, STATUS_LABEL, STATUSES, useMe } from "@/lib/access";
import { PlantPicker } from "@/components/plant-picker";
import { joinCells, splitCells } from "@/lib/cells";
import { AnalysisPanel, CampaignPanel } from "./analysis-views";
import {
  buildSnapshot,
  countChanges,
  DRAFT_ROUTE_KEY,
  emptyRows,
  emptyScenario,
  fetchHeaderRow,
  fetchListPage,
  fetchScenarioData,
  fetchScenarioRows,
  headerChangeCount,
  headerFields,
  headerSnapshot,
  INDEX_QUERY_PREFIX,
  isScenarioKey,
  LIST_KEYS,
  LIST_LABEL,
  metaOfHeader,
  PAGE_SIZE,
  parseDraftState,
  saveDimensionamento,
  SCENARIO_QUERY_PREFIX,
  scenarioFromRows,
  settingsOfHeader,
  stateKey,
  summarize,
  type DraftState,
  type HeaderSnapshot,
  type ListKey,
  type ListRows,
  type Meta,
  type SaveReport,
  type Settings,
  type Snapshot,
  type SpRow,
} from "@/lib/scenario-store";

type Selection = { kind: "buffer"; key: string } | { kind: "machine"; id: string } | null;
type Mutate = (fn: (d: Scenario) => void) => void;

const PRIORITY_TONE: Record<Priority, { label: string; badge: string; dot: string }> = {
  alta: {
    label: "Alta",
    badge: "border-red-600/30 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200",
    dot: "bg-red-600",
  },
  media: {
    label: "Média",
    badge: "border-amber-600/30 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  baixa: {
    label: "Baixa",
    badge: "border-sky-600/30 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
    dot: "bg-sky-600",
  },
};

function parseNum(raw: string): number | null | undefined {
  const s = raw.trim().replace(/\s/g, "");
  if (s === "") return null;
  const t = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

const toText = (v: number | null | undefined) =>
  v == null ? "" : String(Math.round(v * 1000) / 1000).replace(".", ",");

function targetKey(t: RecTarget) {
  return t.kind === "buffer" ? `b:${t.key}` : t.kind === "machine" ? `m:${t.id}` : "s";
}

// ---------- pequenos componentes ----------
function NumInput({
  value,
  onCommit,
  label,
  allowEmpty = false,
  className,
  placeholder,
  disabled,
  invalid,
}: {
  value: number | null | undefined;
  onCommit: (v: number | null) => void;
  label: string;
  allowEmpty?: boolean;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      defaultValue={toText(value)}
      placeholder={placeholder}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      onChange={(e) => {
        const p = parseNum(e.target.value);
        if (p === undefined || (p === null && !allowEmpty)) return;
        onCommit(p == null ? null : Math.max(0, p));
      }}
      className={cn("ml-auto block h-8 w-20 px-2 text-right tabular-nums", className)}
    />
  );
}

/** Listas de sugestão (dicionário da planta): escolher um item existente ou digitar um novo. */
function DictionaryLists({ plant }: { plant: string }) {
  const dict = useDictionary(plant);
  const of = (k: DictKind) => (dict.data ?? []).filter((i) => i.kind === k && i.active);
  return (
    <>
      {(["celula", "modelo", "maquina"] as DictKind[]).map((k) => (
        <datalist key={k} id={`dic-${k}`}>
          {of(k).map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
      ))}
      <datalist id="dic-unidade">
        {(dict.data ?? [])
          .filter((i) => (i.kind === "maquina" || i.kind === "celula") && i.active)
          .map((i) => (
            <option key={i.id} value={i.name} label={i.kind === "celula" ? "célula" : "máquina"} />
          ))}
      </datalist>
      <datalist id="dic-celula-linha">
        {(dict.data ?? [])
          .filter((i) => i.kind === "celula" && i.active)
          .map((i) => (
            <option key={i.id} value={i.name} />
          ))}
      </datalist>
    </>
  );
}

/** Células envolvidas no estudo: várias, escolhidas do Master data ou digitadas. */
function CellsPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState("");
  const list = splitCells(value);
  const add = () => {
    const t = text.trim().replace(/,/g, " ");
    if (!t) return;
    if (!list.some((c) => c.toLowerCase() === t.toLowerCase())) onChange(joinCells([...list, t]));
    setText("");
  };
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span id="cells-label">Células envolvidas</span>
      {list.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-labelledby="cells-label" data-no-translate>
          {list.map((c) => (
            <li key={c} className="inline-flex items-center gap-1 rounded-full border bg-muted/60 py-0.5 pr-1 pl-2.5 text-xs font-medium">
              {c}
              <button
                type="button"
                aria-label={`Remover ${c}`}
                className="rounded-full p-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => onChange(joinCells(list.filter((x) => x !== c)))}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          aria-labelledby="cells-label"
          list="dic-celula-linha"
          value={text}
          maxLength={80}
          autoComplete="off"
          placeholder="Escolha ou digite"
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" variant="outline" size="sm" disabled={!text.trim()} className="h-9">
          <Plus aria-hidden="true" /> Adicionar
        </Button>
      </form>
    </div>
  );
}

function TextInput({
  value,
  onCommit,
  label,
  className,
  maxLength,
  list,
}: {
  value: string;
  onCommit: (v: string) => void;
  label: string;
  className?: string;
  maxLength?: number;
  list?: string;
}) {
  return (
    <Input
      aria-label={label}
      list={list}
      autoComplete={list ? "off" : undefined}
      defaultValue={value}
      maxLength={maxLength}
      onChange={(e) => onCommit(e.target.value)}
      className={cn("h-8 px-2", className)}
    />
  );
}

function Stepper({
  value,
  onChange,
  label,
  min = 1,
  max = 12,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  min?: number;
  max?: number;
}) {
  return (
    <div className="inline-flex items-center rounded-md border" role="group" aria-label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Diminuir ${label.toLowerCase()}`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus aria-hidden="true" />
      </Button>
      <span className="w-8 text-center text-sm font-medium tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Aumentar ${label.toLowerCase()}`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}

function PriorityBadge({ p }: { p: Priority }) {
  return (
    <Badge variant="outline" className={cn("shrink-0", PRIORITY_TONE[p].badge)}>
      <span className={cn("size-1.5 rounded-full", PRIORITY_TONE[p].dot)} data-mark aria-hidden="true" />
      {PRIORITY_TONE[p].label}
    </Badge>
  );
}

function RecCard({ rec, onOpen, compact }: { rec: Recommendation; onOpen?: (t: RecTarget) => void; compact?: boolean }) {
  const canOpen = !!onOpen && rec.target.kind !== "sistema";
  return (
    <article className="rounded-lg border bg-card p-3">
      <div className="flex items-start gap-2">
        <PriorityBadge p={rec.priority} />
        {canOpen ? (
          <button
            type="button"
            onClick={() => onOpen?.(rec.target)}
            className="min-w-0 text-left text-sm leading-snug font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {rec.title}
          </button>
        ) : (
          <h4 className="min-w-0 text-sm leading-snug font-medium">{rec.title}</h4>
        )}
      </div>
      <p className={cn("mt-1.5 text-sm leading-relaxed text-muted-foreground", compact && "line-clamp-3")}>{rec.why}</p>
      {rec.actions.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
          {rec.actions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{children}</dd>
    </div>
  );
}

// ---------- mapa do fluxo ----------
const MACHINE_STATUS: Record<MachineStatus, { label: string; tone: string }> = {
  ok: { label: "Atende", tone: "border-green-600/30 bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200" },
  extra: { label: "Usa horas extras", tone: "border-amber-600/30 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  inviavel: { label: "Inviável", tone: "border-red-600/30 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200" },
  dados: { label: "Falta CT", tone: "border-red-600/30 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200" },
  "sem-uso": { label: "Sem uso", tone: "border-border text-muted-foreground" },
};

function machineMode(p: MachinePlan) {
  if (!p.members.length) return "Sem uso no fluxo";
  const st = p.stations > 1 ? `${p.stations} estações · ` : "";
  return `${st}${p.cyclic ? "em lotes, com troca" : "contínua, no ritmo da demanda"}`;
}

function FlowMap({
  sc,
  fa,
  sel,
  onSelect,
  recsByTarget,
}: {
  sc: Scenario;
  fa: FlowAnalysis;
  sel: Selection;
  onSelect: (s: Selection) => void;
  recsByTarget: Map<string, Recommendation[]>;
}) {
  const bufByKey = new Map(fa.buffers.map((b) => [b.key, b]));
  const machineById = new Map(sc.machines.map((k) => [k.id, k]));
  const smBy = new Map(fa.supermarkets.map((s) => [s.boundary, s]));

  const machineCell = (modelId: string, active: boolean, s: number) => {
    const mid = sc.routes[modelId]?.[s] ?? null;
    const k = mid ? machineById.get(mid) : undefined;
    if (!k)
      return (
        <div className="h-full min-h-16 rounded-md border border-dashed">
          <span className="sr-only">Sem máquina nesta etapa</span>
        </div>
      );
    const p = fa.machines[k.id];
    const rate = machineRate(k, modelId);
    const selected = sel?.kind === "machine" && sel.id === k.id;
    const shared = (p?.members.length ?? 0) > 1;
    const util = p?.util ?? 0;
    const bad = p?.status === "inviavel" || p?.status === "dados";
    return (
      <button
        type="button"
        data-cell
        aria-pressed={selected}
        aria-label={`${k.name}: ${rate > 0 ? `${fmt1(rate)} peças por hora` : "CT não informado"}, carga ${fmtPct(util)} das horas da linha, ${p ? MACHINE_STATUS[p.status].label : ""}`}
        onClick={() => onSelect(selected ? null : { kind: "machine", id: k.id })}
        className={cn(
          "flex h-full min-h-16 w-full flex-col gap-1 rounded-md border bg-background px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
          selected && "border-primary ring-2 ring-primary",
          bad && "border-red-600/50",
          p?.status === "extra" && "border-amber-600/50",
          !active && "opacity-60",
        )}
      >
        <span className="flex items-center justify-between gap-1">
          <span className="truncate text-[13px] font-semibold">{k.name}</span>
          <span className="flex items-center gap-1">
            {bad && <CircleAlert className="size-3.5 text-red-700 dark:text-red-300" aria-hidden="true" />}
            {p?.status === "extra" && <TriangleAlert className="size-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />}
            {shared && <Layers className="size-3.5 text-muted-foreground" aria-hidden="true" />}
          </span>
        </span>
        <span className={cn("text-xs tabular-nums", rate > 0 ? "text-muted-foreground" : "font-medium text-red-700 dark:text-red-300")}>
          {rate > 0 ? `${fmt1(rate)} pcs/h${p?.cyclic ? " · lotes" : ""}` : "sem CT"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span
              data-mark
              className={cn("block h-full rounded-full", util > 1 ? "bg-red-600" : "bg-primary")}
              style={{ width: `${Math.min(100, util * 100)}%` }}
            />
          </span>
          <span className={cn("text-[11px] tabular-nums", util > 1 ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground")}>
            {fmtPct(util)}
          </span>
        </span>
      </button>
    );
  };

  const bufferCell = (modelId: string, active: boolean, b: number) => {
    if (!active) return <div className="min-h-16" />;
    const ba = bufByKey.get(`${modelId}|${b}`);
    if (!ba) return <div className="min-h-16" />;
    const selected = sel?.kind === "buffer" && sel.key === ba.key;
    const recsHere = recsByTarget.get(`b:${ba.key}`) ?? [];
    const modelName = sc.models.find((m) => m.id === modelId)?.name ?? modelId;
    const label = `${bufferCode(sc, b)} do ${modelName}: ${ba.capacityPcs == null ? (ba.status === "inviavel" ? "não dimensionado, processo inviável" : "indefinido") : `supermercado ${ba.containers != null ? `${ba.containers} caixas, ` : ""}${fmt0(ba.capacityPcs)} peças`}${recsHere.length ? `, ${plural(recsHere.length, "recomendação", "recomendações")}` : ""}`;
    return (
      <button
        type="button"
        data-cell
        aria-pressed={selected}
        aria-label={label}
        onClick={() => onSelect(selected ? null : { kind: "buffer", key: ba.key })}
        className={cn(
          "flex h-full min-h-16 w-full flex-col justify-between gap-1 rounded-md border border-dashed bg-muted/40 px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
          selected && "border-solid border-primary ring-2 ring-primary",
        )}
      >
        <span className="flex items-baseline justify-between gap-1">
          <span className="text-base leading-none font-semibold tabular-nums">
            {ba.capacityPcs == null ? "—" : ba.containers != null ? `${ba.containers} cx` : `${fmt0(ba.capacityPcs)} pcs`}
          </span>
          {ba.status !== "ok" && <CircleAlert className="size-3.5 text-red-700 dark:text-red-300" aria-hidden="true" />}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {ba.status === "inviavel"
            ? "inviável"
            : ba.status === "dados"
              ? "falta dado"
              : ba.containers != null ? `${fmt0(ba.capacityPcs ?? 0)} pcs (${fmt0(ba.multiple)}/cx)` : "sem pcs/caixa"}
        </span>
      </button>
    );
  };

  return (
    <div className="overflow-x-auto rounded-xl border bg-card p-2">
      <table className="w-full min-w-[980px] border-separate border-spacing-1.5 text-sm">
        <thead>
          <tr>
            <th scope="col" className="px-1 text-left text-xs font-medium text-muted-foreground">
              Família
            </th>
            {sc.stages.map((st, s) => (
              <Fragment key={st.id}>
                {s > 0 && (
                  <th scope="col" className="px-1 text-left text-xs font-medium">
                    <span className="text-foreground">{bufferCode(sc, s - 1)}</span>
                    <span className="text-muted-foreground"> · {sc.buffers[s - 1]?.name}</span>
                  </th>
                )}
                <th scope="col" className="px-1 text-left text-xs font-semibold text-foreground">
                  {st.name}
                </th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {sc.models.map((m) => (
            <tr key={m.id}>
              <th scope="row" className="w-28 px-1 text-left align-middle">
                <span className={cn("block text-sm font-semibold", !m.active && "text-muted-foreground line-through")}>{m.name}</span>
                <span className="block text-xs font-normal text-muted-foreground tabular-nums">
                  {!m.active
                    ? "inativo"
                    : fa.lots[m.id] != null
                      ? `lote ${fmt0(fa.lots[m.id] ?? 0)}`
                      : m.demandPerDay
                        ? "contínuo"
                        : "sem demanda"}
                </span>
              </th>
              {sc.stages.map((st, s) => (
                <Fragment key={st.id}>
                  {s > 0 && <td className="align-top">{bufferCell(m.id, m.active, s - 1)}</td>}
                  <td className="align-top">{machineCell(m.id, m.active, s)}</td>
                </Fragment>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="px-1 pt-1 text-left text-xs font-medium text-muted-foreground">
              Supermercado
            </th>
            {sc.stages.map((st, s) => {
              const sm = s > 0 ? smBy.get(s - 1) : undefined;
              return (
                <Fragment key={st.id}>
                  {s > 0 && (
                    <td className="px-2 pt-1 text-xs tabular-nums">
                      {sm ? (
                        <>
                          <span className="font-semibold">{sm.containers != null ? `${sm.containers} caixas` : `${fmt0(sm.capacityPcs)} pcs`}</span>
                          {sm.containers != null && <span className="text-muted-foreground"> · {fmt0(sm.capacityPcs)} pcs</span>}
                          {sm.open > 0 && <span className="text-muted-foreground"> · {sm.open} sem cálculo</span>}
                        </>
                      ) : null}
                    </td>
                  )}
                  <td />
                </Fragment>
              );
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ---------- painel de detalhe ----------
function windowsText(w: [number, number][]) {
  if (!w.length) return "—";
  return w.map(([a, b]) => `${fmt2(a)}–${fmt2(b)} h`).join(", ");
}

function TrajectoryChart({ b, cycleH }: { b: BufferPlan; cycleH: number }) {
  const W = 360;
  const Hh = 120;
  const max = Math.max(1, ...b.curve);
  const x = (t: number) => (t / cycleH) * W;
  const y = (v: number) => Hh - (v / max) * (Hh - 8);
  const pts = b.curve.map((v, i) => `${x((i / CURVE_POINTS) * cycleH).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <figure className="space-y-1">
      <svg viewBox={`0 0 ${W} ${Hh + 22}`} className="w-full" role="img" aria-label={`Estoque do buffer ao longo do ciclo de ${fmtH(cycleH)}: de ${fmt0(Math.min(...b.curve))} a ${fmt0(max)} peças`}>
        <line x1={0} x2={W} y1={Hh} y2={Hh} className="stroke-border" />
        <polyline points={pts} fill="none" className="stroke-primary" strokeWidth={2} />
        {b.inWindows.map(([a, c], i) => (
          <rect key={`i${i}`} x={x(a)} width={Math.max(1, x(c) - x(a))} y={Hh + 4} height={6} className="fill-emerald-600" />
        ))}
        {b.outWindows.map(([a, c], i) => (
          <rect key={`o${i}`} x={x(a)} width={Math.max(1, x(c) - x(a))} y={Hh + 13} height={6} className="fill-sky-600" />
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 bg-primary" data-mark aria-hidden="true" /> estoque
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-emerald-600" data-mark aria-hidden="true" /> anterior produzindo
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-sky-600" data-mark aria-hidden="true" /> seguinte consumindo
        </span>
        <span>0 a {fmtH(cycleH)}</span>
      </figcaption>
    </figure>
  );
}

function BufferDetail({ sc, fa, b, recs, onBack }: { sc: Scenario; fa: FlowAnalysis; b: BufferPlan; recs: Recommendation[]; onBack: () => void }) {
  const m = sc.models.find((x) => x.id === b.modelId);
  const U = fa.machines[b.fromId];
  const W = fa.machines[b.toId];
  const code = bufferCode(sc, b.boundary);
  const sm = fa.supermarkets.find((s) => s.boundary === b.boundary);
  const side = (p: MachinePlan | undefined, mode: "lote" | "continuo", rate: number, w: [number, number][]) => {
    if (!p) return "—";
    if (mode === "continuo") return `${p.name} roda contínua, ${fmt1(fa.demandRate[b.modelId] ?? 0)} pcs/h (ritmo da demanda).`;
    const wt = windowsText(w);
    return `${p.name} produz o lote de ${fmt0(b.lot ?? 0)} pcs a ${fmt1(rate)} pcs/h${wt ? ` em ${wt}` : ""} e fica o resto do ciclo em outras famílias ou em troca.`;
  };
  return (
    <div className="space-y-5">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> Resumo
        </Button>
        <h2 id="painel-title" className="mt-1 text-lg font-semibold">
          {code} · {sc.buffers[b.boundary]?.name} — {m?.name}
        </h2>
        <p className="text-sm text-muted-foreground">
          {U?.name} → {W?.name}
        </p>
      </div>
      {b.status !== "ok" ? (
        <p className="rounded-lg border border-red-600/30 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{b.note}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <p className="text-4xl leading-none font-semibold tabular-nums">
              {b.containers != null ? b.containers : fmt0(b.capacityPcs ?? 0)}
              <span className="ml-1 text-base font-normal text-muted-foreground">
                {b.containers != null ? `caixas no supermercado (${fmt0(b.capacityPcs ?? 0)} pcs)` : "pcs no supermercado (informe pcs/caixa)"}
              </span>
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="Para começar, abasteça com">
              {b.multiple > 0 ? plural(Math.ceil(b.startPcs / b.multiple - 1e-6), "caixa", "caixas") : `${fmt0(Math.ceil(b.startPcs - 1e-6))} pcs`}
            </Fact>
            <Fact label="Cobertura da demanda">{b.coverageH != null ? fmtH(b.coverageH) : "—"}</Fact>
          </dl>
          <section aria-labelledby="calc-title" className="space-y-2 rounded-lg bg-muted/60 p-3 text-sm leading-relaxed">
            <h3 id="calc-title" className="text-xs font-medium text-muted-foreground">
              Como foi calculado
            </h3>
            <p>Entrada: {side(U, b.inMode, b.inRate, b.inWindows)}</p>
            <p>Saída: {side(W, b.outMode, b.outRate, b.outWindows)}</p>
            <p>
              A {U?.name} troca a cada {U?.cyclic ? fmtH(U.cycleH) : "— (contínua)"} e a {W?.name} a cada {W?.cyclic ? fmtH(W.cycleH) : "— (contínua)"}; elas não seguem a mesma sequência, então o app considera o pior encontro: a anterior no ponto mais baixo e a seguinte no mais alto. Lotes da anterior: {fmt1(b.swingIn)} pcs; da seguinte: {fmt1(b.swingOut)} pcs. A maior falta é o estoque
              que precisa existir no início ({fmt1(b.startPcs - b.breakPcs - b.safetyPcs)} pcs); a distância entre a maior falta e o maior acúmulo é a
              capacidade ({fmt1(b.maxPcs - b.breakPcs - b.safetyPcs)} pcs)
              {b.breakPcs > 0
                ? `. Somam-se ${fmt1(b.breakPcs)} pcs/dia produzidos ou consumidos nas horas extras, que precisam ficar estocados.`
                : "."}
              {b.safetyPcs > 0 ? ` Segurança: + ${fmt1(b.safetyPcs)} pcs (${fmtH(fa.safetyH)} de demanda).` : ""}{" "}
              Arredondado ao contenedor: {fmt0(b.capacityPcs ?? 0)} pcs.
            </p>
          </section>
          {b.curveH > 0 && <TrajectoryChart b={b} cycleH={b.curveH} />}
          {sm && sm.pairs.length > 1 && (
            <p className="text-sm text-muted-foreground">
              {`No supermercado ${code}, cada família reserva o seu espaço: ${fmt0(sm.capacityPcs)} pcs no total (soma dos picos individuais: ${fmt0(sm.sumOfPeaks)}; máximo ao mesmo tempo: ${fmt0(sm.simultaneousPcs)}).`}
            </p>
          )}
        </>
      )}
      <section aria-labelledby="buf-recs" className="space-y-2.5">
        <h3 id="buf-recs" className="text-sm font-semibold">
          Recomendações {recs.length > 0 && <span className="font-normal text-muted-foreground">({recs.length})</span>}
        </h3>
        {recs.length ? recs.map((r) => <RecCard key={r.id} rec={r} />) : <p className="text-sm text-muted-foreground">Nenhuma ação apontada para este buffer.</p>}
      </section>
    </div>
  );
}

function MachineDetail({ sc, fa, p, recs, onBack }: { sc: Scenario; fa: FlowAnalysis; p: MachinePlan; recs: Recommendation[]; onBack: () => void }) {
  const k = sc.machines.find((x) => x.id === p.id);
  const name = (id: string) => sc.models.find((x) => x.id === id)?.name ?? id;
  if (!k) return null;
  const H = fa.hoursPerDay;
  const sched = (p.cyclic ? p.tasks.slice() : []).sort((a, b) => a.start - b.start || a.station - b.station);
  return (
    <div className="space-y-5">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> Resumo
        </Button>
        <h2 id="painel-title" className="mt-1 text-lg font-semibold">
          {p.name}
        </h2>
        <p className="text-sm text-muted-foreground">{machineMode(p)}</p>
      </div>
      <Badge variant="outline" className={MACHINE_STATUS[p.status].tone}>
        {MACHINE_STATUS[p.status].label}
      </Badge>
      <div>
        <div className="flex items-baseline justify-between text-sm">
          <span>Carga diária</span>
          <span className="font-semibold tabular-nums">
            {fmtH(p.loadH)} de {fmtH(H)} · {fmtPct(p.util)}
          </span>
        </div>
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div data-mark className={cn("h-full", p.util > 1 ? "bg-red-600" : "bg-primary")} style={{ width: `${Math.min(100, p.util * 100)}%` }} />
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-3">
          <Fact label="OEE">{fmtPct(k.oee)}</Fact>
          <Fact label="Tempo de troca por rodada">{p.cyclic ? fmtMin(p.setupPerCycleMin) : "—"}</Fact>
          <Fact label="Troca por dia">{p.cyclic ? fmtH(p.setupLossH) : "—"}</Fact>
          <Fact label="Horas extras disponíveis">{fmtH(p.extraAvailH)}</Fact>
          <Fact label="Horas extras usadas">{fmtH(p.extraUsedH)}</Fact>
          {p.status === "inviavel" && <Fact label="Faltam por dia">{`${fmtH(p.extraNeededH)}${p.deficitPcsDay > 0 ? ` · ${fmt0(p.deficitPcsDay)} pcs` : ""}`}</Fact>}
          {p.cyclic && <Fact label="Ciclo mínimo desta máquina">{fmtH(p.minCycleH)}</Fact>}
        </dl>
        {p.stations > 1 && (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            As estações dividem o mesmo recurso: estações contínuas reservam a fração que a demanda pede; as estações em lote dividem o
            restante, uma peça de cada por vez. Uma estação em troca não para as outras.
          </p>
        )}
      </div>
      {p.stationPlans.length > 0 && (
        <section aria-labelledby="st-title" className="space-y-1">
          <h3 id="st-title" className="text-sm font-semibold">
            {p.stations > 1 ? "Estações e sequência" : "Sequência"}
          </h3>
          <ul className="space-y-1 text-sm">
            {p.stationPlans.map((s) => (
              <li key={s.index}>
                {p.stations > 1 && <span className="font-medium">Estação {s.index + 1}: </span>}
                {s.models.map(name).join(" → ")}{" "}
                <span className="text-muted-foreground">{s.batch ? `· em lotes, ${fmtMin(s.setupMin)} de troca por rodada` : "· contínua"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="mm-title">
        <h3 id="mm-title" className="text-sm font-semibold">
          Famílias nesta máquina
        </h3>
        <Table className="mt-1 text-xs">
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 px-1.5">Família</TableHead>
              <TableHead className="h-8 px-1.5 text-right">CT (s)</TableHead>
              <TableHead className="h-8 px-1.5 text-right">Capac. pcs/h</TableHead>
              <TableHead className="h-8 px-1.5 text-right">Demanda pcs/h</TableHead>
              <TableHead className="h-8 px-1.5 text-right">Lote</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Object.keys(p.rates).map((id) => (
              <TableRow key={id}>
                <TableCell className="px-1.5 py-1.5 font-medium">{name(id)}</TableCell>
                <TableCell className="px-1.5 py-1.5 text-right tabular-nums">{k.ct[id] != null ? fmt1(k.ct[id] ?? 0) : "—"}</TableCell>
                <TableCell className="px-1.5 py-1.5 text-right tabular-nums">{p.rates[id] > 0 ? fmt1(p.rates[id]) : "—"}</TableCell>
                <TableCell className="px-1.5 py-1.5 text-right tabular-nums">{fmt1(fa.demandRate[id] ?? 0)}</TableCell>
                <TableCell className="px-1.5 py-1.5 text-right tabular-nums">
                  {p.stationPlans.some((s) => s.batch && s.models.includes(id)) ? fmt0(p.lots[id] ?? 0) : "contínuo"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      {sched.length > 0 && (
        <section aria-labelledby="sched-title">
          <h3 id="sched-title" className="text-sm font-semibold">
            Programação: troca a cada {fmtH(p.cycleH)}
          </h3>
          <ul className="mt-1 space-y-0.5 text-xs tabular-nums">
            {sched.map((t, i) => (
              <li key={i} className={cn(t.type === "setup" && "text-muted-foreground")}>
                {fmt2(t.start)}–{fmt2(t.end)} h{p.stations > 1 ? ` · est. ${t.station + 1}` : ""} ·{" "}
                {t.type === "prod" ? `produz ${fmt0(t.qty)} ${name(t.model)}` : `troca ${name(t.from ?? "")} → ${name(t.model)}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {k.note && <p className="text-sm">Observação: {k.note}</p>}
      <section aria-labelledby="m-recs" className="space-y-2.5">
        <h3 id="m-recs" className="text-sm font-semibold">
          Recomendações {recs.length > 0 && <span className="font-normal text-muted-foreground">({recs.length})</span>}
        </h3>
        {recs.length ? recs.map((r) => <RecCard key={r.id} rec={r} />) : <p className="text-sm text-muted-foreground">Nenhuma ação apontada para esta máquina.</p>}
      </section>
    </div>
  );
}

function SummaryPanel({
  recs,
  showAll,
  setShowAll,
  onOpen,
}: {
  recs: Recommendation[];
  showAll: boolean;
  setShowAll: (v: boolean) => void;
  onOpen: (t: RecTarget) => void;
}) {
  const counts = { alta: 0, media: 0, baixa: 0 } as Record<Priority, number>;
  for (const r of recs) counts[r.priority]++;
  const visible = showAll ? recs : recs.filter((r) => r.priority !== "baixa");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="painel-title" className="text-lg font-semibold">
          Recomendações
        </h2>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={showAll ? "todas" : "prioritarias"}
          onValueChange={(v) => v && setShowAll(v === "todas")}
          aria-label="Prioridades exibidas"
        >
          <ToggleGroupItem value="prioritarias">Alta e média</ToggleGroupItem>
          <ToggleGroupItem value="todas">Todas</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quantidade por prioridade">
        {(["alta", "media", "baixa"] as Priority[]).map((p) => (
          <Badge key={p} variant="outline" className={PRIORITY_TONE[p].badge}>
            {PRIORITY_TONE[p].label}: {counts[p]}
          </Badge>
        ))}
      </div>
      {visible.length ? (
        <ul className="space-y-2.5">
          {visible.map((r) => (
            <li key={r.id}>
              <RecCard rec={r} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhuma recomendação com essas prioridades.</p>
      )}
    </div>
  );
}

// ---------- dados de entrada ----------
function InputsEditor({
  sc,
  fa,
  meta,
  version,
  tab,
  onTabChange,
  mutate,
  onRemoveModel,
  onRemoveMachine,
  updateSettings,
  updateMeta,
}: {
  sc: Scenario;
  fa: FlowAnalysis;
  meta: Meta;
  version: number;
  tab: string;
  onTabChange: (t: string) => void;
  mutate: Mutate;
  onRemoveModel: (id: string) => void;
  onRemoveMachine: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  updateMeta: (patch: Partial<Meta>) => void;
}) {
  const me = useMe();
  const sharedMachines = sc.machines.filter((k) => (fa.machines[k.id]?.members.length ?? 0) >= 2);
  const [matrixId, setMatrixId] = useState<string>("");
  const [matrixVersion, setMatrixVersion] = useState(0);
  const matrixMachine = sharedMachines.find((k) => k.id === matrixId) ?? sharedMachines[0];
  const v = version;

  const addModel = () =>
    mutate((d) => {
      let i = d.models.length + 1;
      while (d.models.some((m) => m.id === `m${i}`)) i++;
      const id = `m${i}`;
      d.models.push({ id, name: `Família ${i}`, active: true, kind: "campanha", campaign: 0, demandPerDay: null });
      d.routes[id] = d.stages.map(() => null);
      d.multiples[id] = d.buffers.map(() => null);
    });
  const addMachine = () =>
    mutate((d) => {
      let i = d.machines.length + 1;
      while (d.machines.some((k) => k.id === `k${i}`)) i++;
      d.machines.push({ id: `k${i}`, name: `Máquina ${i}`, oee: 0.85, setupMin: 0, lotsPerCycle: 1, ct: {}, setupOverrides: {} });
    });
  const addStage = () =>
    mutate((d) => {
      let i = d.stages.length + 1;
      while (d.stages.some((s) => s.id === `s${i}`)) i++;
      const name = `Etapa ${d.stages.length + 1}`;
      d.stages.push({ id: `s${i}`, name });
      if (d.stages.length >= 2) {
        const code = String.fromCharCode(65 + Math.min(25, d.buffers.length));
        d.buffers.push({ code, name: `Antes ${name}` });
      }
      for (const m of d.models) {
        const r = (d.routes[m.id] ??= []);
        r.length = d.stages.length - 1;
        r.push(null);
        const mu = (d.multiples[m.id] ??= []);
        mu.length = d.buffers.length;
      }
    });
  const removeStage = (s: number) =>
    mutate((d) => {
      if (d.stages.length <= 2) return;
      const bi = s === 0 ? 0 : s - 1;
      d.stages.splice(s, 1);
      d.buffers.splice(bi, 1);
      for (const m of d.models) {
        d.routes[m.id]?.splice(s, 1);
        d.multiples[m.id]?.splice(bi, 1);
      }
    });

  const headCls = "h-9 px-3 text-xs font-semibold whitespace-nowrap text-muted-foreground";
  const cellCls = "px-3 py-1.5";

  return (
    <Tabs value={tab} onValueChange={onTabChange} className="gap-3">
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="modelos">Famílias</TabsTrigger>
        <TabsTrigger value="maquinas">Máquinas e CT</TabsTrigger>
        <TabsTrigger value="fluxo">Fluxo</TabsTrigger>
        <TabsTrigger value="contenedores">Contenedores</TabsTrigger>
        <TabsTrigger value="setups">Changeovers de→para</TabsTrigger>
        <TabsTrigger value="parametros">Parâmetros</TabsTrigger>
      </TabsList>

      <TabsContent value="modelos" className="space-y-3">
        <Table className="w-auto">
          <TableHeader>
            <TableRow>
              <TableHead className={headCls}>Família</TableHead>
              <TableHead className={headCls}>Ativo</TableHead>
              <TableHead className={cn(headCls, "text-right")}>{sc.demandUnit === "semana" ? "Demanda (pcs/semana)" : "Demanda (pcs/dia)"}</TableHead>
              <TableHead className={headCls}>
                <span className="sr-only">Remover</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sc.models.map((m) => (
              <TableRow key={m.id}>
                <TableCell className={cellCls}>
                  <TextInput
                    key={`${v}-${m.id}-n`}
                    label={`Nome da família ${m.name}`}
                    list="dic-modelo"
                    value={m.name}
                    className="w-32"
                    onCommit={(t) => mutate((d) => void (d.models.find((x) => x.id === m.id)!.name = t))}
                  />
                </TableCell>
                <TableCell className={cellCls}>
                  <Switch
                    checked={m.active}
                    aria-label={`${m.name} ativo`}
                    onCheckedChange={(c) => mutate((d) => void (d.models.find((x) => x.id === m.id)!.active = c))}
                  />
                </TableCell>
                <TableCell className={cn(cellCls, "text-right")}>
                  <NumInput
                    key={`${v}-${m.id}-d`}
                    label={`Demanda diária do ${m.name}`}
                    value={m.demandPerDay}
                    allowEmpty
                    placeholder="—"
                    className="ml-auto w-24"
                    onCommit={(x) => mutate((d) => void (d.models.find((y) => y.id === m.id)!.demandPerDay = x))}
                  />
                </TableCell>
                <TableCell className={cn(cellCls, "text-right")}>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remover ${m.name}`} onClick={() => onRemoveModel(m.id)}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Button variant="outline" size="sm" onClick={addModel}>
          <Plus aria-hidden="true" /> Adicionar família
        </Button>
      </TabsContent>

      <TabsContent value="maquinas" className="space-y-3">
        <Table className="w-auto">
          <TableHeader>
            <TableRow>
              <TableHead className={headCls}>Máquina ou célula</TableHead>
              <TableHead className={cn(headCls, "text-right")}>OEE (%)</TableHead>
              <TableHead className={cn(headCls, "text-right")}>Changeover padrão (min)</TableHead>
              <TableHead className={cn(headCls, "text-center")}>Estações</TableHead>
              <TableHead className={cn(headCls, "text-right")}>Horas extras/dia</TableHead>
              {sc.models.map((m) => (
                <TableHead key={m.id} className={cn(headCls, "text-right")}>
                  CT {m.name} (s)
                </TableHead>
              ))}
              <TableHead className={headCls}>
                <span className="sr-only">Remover</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sc.machines.map((k) => (
              <TableRow key={k.id}>
                <TableCell className={cellCls}>
                  <TextInput
                    key={`${v}-${k.id}-n`}
                    label={`Nome da máquina ${k.name}`}
                    list="dic-unidade"
                    value={k.name}
                    className="w-28"
                    onCommit={(t) => mutate((d) => void (d.machines.find((x) => x.id === k.id)!.name = t))}
                  />
                </TableCell>
                <TableCell className={cellCls}>
                  <NumInput
                    key={`${v}-${k.id}-o`}
                    label={`OEE da ${k.name}`}
                    value={k.oee * 100}
                    className="ml-auto w-16"
                    onCommit={(x) => mutate((d) => void (d.machines.find((y) => y.id === k.id)!.oee = Math.min(100, x ?? 0) / 100))}
                  />
                </TableCell>
                <TableCell className={cellCls}>
                  <NumInput
                    key={`${v}-${k.id}-s`}
                    label={`Changeover padrão da ${k.name}`}
                    value={k.setupMin}
                    className="ml-auto w-16"
                    onCommit={(x) => mutate((d) => void (d.machines.find((y) => y.id === k.id)!.setupMin = x ?? 0))}
                  />
                </TableCell>
                <TableCell className={cn(cellCls, "text-center")}>
                  <Stepper
                    label={`Estações da ${k.name}`}
                    max={8}
                    value={k.stations ?? 1}
                    onChange={(x) => mutate((d) => void (d.machines.find((y) => y.id === k.id)!.stations = x))}
                  />
                </TableCell>
                <TableCell className={cellCls}>
                  <NumInput
                    key={`${v}-${k.id}-x`}
                    label={`Horas extras por dia disponíveis na ${k.name}`}
                    value={k.extraHours ?? 0}
                    className="ml-auto w-16"
                    onCommit={(x) => mutate((d) => void (d.machines.find((y) => y.id === k.id)!.extraHours = Math.min(24, Math.max(0, x ?? 0))))}
                  />
                </TableCell>
                {sc.models.map((m) => (
                  <TableCell key={m.id} className={cellCls}>
                    <NumInput
                      key={`${v}-${k.id}-ct-${m.id}`}
                      label={`CT do ${m.name} na ${k.name}`}
                      value={k.ct[m.id] ?? null}
                      allowEmpty
                      placeholder="—"
                      className="ml-auto w-16"
                      onCommit={(x) =>
                        mutate((d) => {
                          const y = d.machines.find((z) => z.id === k.id)!;
                          if (x == null || x <= 0) delete y.ct[m.id];
                          else y.ct[m.id] = x;
                        })
                      }
                    />
                  </TableCell>
                ))}
                <TableCell className={cn(cellCls, "text-right")}>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remover ${k.name}`} onClick={() => onRemoveMachine(k.id)}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Button variant="outline" size="sm" onClick={addMachine}>
          <Plus aria-hidden="true" /> Adicionar máquina ou célula
        </Button>
        <p className="max-w-3xl text-xs text-muted-foreground">
          Cada linha pode ser uma máquina ou uma célula inteira, como você preferir: escolha da lista ou digite. Para usar uma célula como etapa, escolha uma célula dos Cadastros ou uma das células do estudo.
        </p>
      </TabsContent>

      <TabsContent value="fluxo" className="space-y-3">
        <Table className="w-auto">
          <TableHeader>
            <TableRow>
              <TableHead className={headCls}>Família</TableHead>
              {sc.stages.map((st, s) => (
                <TableHead key={st.id} className={cn(headCls, "py-1.5")}>
                  <div className="flex items-center gap-1">
                    <TextInput
                      key={`${v}-${st.id}-n`}
                      label={`Nome da etapa ${s + 1}`}
                      value={st.name}
                      className="w-28 font-medium"
                      onCommit={(t) => mutate((d) => void (d.stages[s].name = t))}
                    />
                    {sc.stages.length > 2 && (
                      <Button variant="ghost" size="icon-xs" aria-label={`Remover etapa ${st.name}`} onClick={() => removeStage(s)}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sc.models.map((m) => (
              <TableRow key={m.id}>
                <TableCell className={cn(cellCls, "font-medium")}>{m.name}</TableCell>
                {sc.stages.map((st, s) => {
                  const mid = sc.routes[m.id]?.[s] ?? "";
                  const k = sc.machines.find((x) => x.id === mid);
                  const missing = !!k && !(machineRate(k, m.id) > 0);
                  return (
                    <TableCell key={st.id} className={cellCls}>
                      <div className="flex items-center gap-1.5">
                        <NativeSelect
                          size="sm"
                          aria-label={`Máquina do ${m.name} na etapa ${st.name}`}
                          aria-invalid={missing || undefined}
                          value={mid}
                          onChange={(e) =>
                            mutate((d) => {
                              const r = (d.routes[m.id] ??= d.stages.map(() => null));
                              r[s] = e.target.value || null;
                            })
                          }
                        >
                          <NativeSelectOption value="">—</NativeSelectOption>
                          {sc.machines.map((x) => (
                            <NativeSelectOption key={x.id} value={x.id}>
                              {x.name}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                        {missing && <span className="text-xs font-medium text-red-700 dark:text-red-300">sem CT</span>}
                      </div>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Button variant="outline" size="sm" onClick={addStage}>
          <Plus aria-hidden="true" /> Adicionar etapa
        </Button>
      </TabsContent>

      <TabsContent value="contenedores">
        <Table className="w-auto">
          <TableHeader>
            <TableRow>
              <TableHead className={headCls}>Família</TableHead>
              {sc.buffers.map((bf, b) => (
                <TableHead key={`${b}-${sc.stages[b + 1]?.id}`} className={cn(headCls, "py-1.5")}>
                  <div className="flex items-center gap-1">
                    <TextInput
                      key={`${v}-buf-${b}-c-${sc.stages.length}`}
                      label={`Código do buffer ${b + 1}`}
                      value={bf.code}
                      className="w-12 font-medium"
                      onCommit={(t) => mutate((d) => void (d.buffers[b].code = t))}
                    />
                    <TextInput
                      key={`${v}-buf-${b}-n-${sc.stages.length}`}
                      label={`Nome do buffer ${b + 1}`}
                      value={bf.name}
                      className="w-32"
                      onCommit={(t) => mutate((d) => void (d.buffers[b].name = t))}
                    />
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sc.models.map((m) => (
              <TableRow key={m.id}>
                <TableCell className={cn(cellCls, "font-medium")}>{m.name}</TableCell>
                {sc.buffers.map((bf, b) => (
                  <TableCell key={`${b}-${sc.stages[b + 1]?.id}`} className={cellCls}>
                    <NumInput
                      key={`${v}-${m.id}-mult-${b}-${sc.stages.length}`}
                      label={`Peças por contenedor do ${m.name} no buffer ${bf.code}`}
                      value={sc.multiples[m.id]?.[b] ?? null}
                      allowEmpty
                      placeholder="—"
                      className="w-20"
                      onCommit={(x) =>
                        mutate((d) => {
                          const arr = (d.multiples[m.id] ??= d.buffers.map(() => null));
                          arr[b] = x;
                        })
                      }
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TabsContent>

      <TabsContent value="setups" className="space-y-3">
        {matrixMachine ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <NativeSelect
                aria-label="Máquina compartilhada"
                value={matrixMachine.id}
                onChange={(e) => setMatrixId(e.target.value)}
              >
                {sharedMachines.map((k) => (
                  <NativeSelectOption key={k.id} value={k.id}>
                    {k.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <span className="text-sm text-muted-foreground">
                Melhor sequência:{" "}
                <span className="font-medium text-foreground">
                  {(fa.machines[matrixMachine.id]?.stationPlans ?? [])
                    .map((st) => st.models.map((id) => sc.models.find((x) => x.id === id)?.name ?? id).join(" → "))
                    .join(" | ") || "—"}
                </span>{" "}
                · {fmtMin(fa.machines[matrixMachine.id]?.setupPerCycleMin ?? 0)} por rodada
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  mutate((d) => void (d.machines.find((x) => x.id === matrixMachine.id)!.setupOverrides = {}));
                  setMatrixVersion((x) => x + 1);
                }}
              >
                Usar setup padrão ({fmtMin(matrixMachine.setupMin)})
              </Button>
            </div>
            <Table className="w-auto">
              <TableHeader>
                <TableRow>
                  <TableHead className={headCls}>De \ Para</TableHead>
                  {fa.machines[matrixMachine.id].members.map((to) => (
                    <TableHead key={to} className={cn(headCls, "text-right")}>
                      {sc.models.find((x) => x.id === to)?.name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {fa.machines[matrixMachine.id].members.map((from) => (
                  <TableRow key={from}>
                    <TableCell className={cn(cellCls, "font-medium")}>{sc.models.find((x) => x.id === from)?.name}</TableCell>
                    {fa.machines[matrixMachine.id].members.map((to) => (
                      <TableCell key={to} className={cn(cellCls, "text-right")}>
                        {from === to ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <NumInput
                            key={`${v}-${matrixMachine.id}-${from}-${to}-${matrixVersion}`}
                            label={`Changeover de ${sc.models.find((x) => x.id === from)?.name} para ${sc.models.find((x) => x.id === to)?.name} (min)`}
                            value={matrixMachine.setupOverrides[`${from}>${to}`] ?? null}
                            placeholder={toText(setupCost(matrixMachine, from, to))}
                            allowEmpty
                            className="ml-auto w-16"
                            onCommit={(x) =>
                              mutate((d) => {
                                const y = d.machines.find((z) => z.id === matrixMachine.id)!;
                                if (x == null) delete y.setupOverrides[`${from}>${to}`];
                                else y.setupOverrides[`${from}>${to}`] = x;
                              })
                            }
                          />
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma máquina atende duas ou mais famílias ativas.</p>
        )}
      </TabsContent>

      <TabsContent value="parametros">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              Nome do dimensionamento
              <TextInput
                key={`${v}-name`}
                label="Nome do dimensionamento"
                value={sc.name}
                className="w-48"
                maxLength={120}
                onCommit={(t) => updateSettings({ name: t })}
              />
            </label>
            <div className="flex items-center justify-between gap-3 text-sm">
              Divisão e planta
              <PlantPicker
                plants={editPlants(me.data)}
                value={meta.planta}
                onChange={(p) => updateMeta({ planta: p })}
                divisionClassName="w-28"
                plantClassName="w-44"
              />
            </div>
            <label className="flex items-center justify-between gap-3 text-sm">
              Status
              <NativeSelect
                aria-label="Status"
                className="w-48"
                value={asStatus(meta.status)}
                onChange={(e) => updateMeta({ status: e.target.value })}
              >
                {STATUSES.map((st) => (
                  <NativeSelectOption
                    key={st}
                    value={st}
                    disabled={st === "aprovado" && asStatus(meta.status) !== "aprovado" && !canApprove(me.data, meta.planta)}
                  >
                    {STATUS_LABEL[st]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            {!canApprove(me.data, meta.planta) && (
              <p className="text-xs text-muted-foreground">Somente o responsável da planta ou o admin pode aprovar.</p>
            )}
            <CellsPicker key={`${v}-celula`} value={meta.celula} onChange={(t) => updateMeta({ celula: t })} />
            <label className="flex flex-col gap-1.5 text-sm">
              Descrição
              <Textarea
                key={`${v}-descricao`}
                defaultValue={meta.descricao}
                maxLength={2000}
                rows={3}
                onChange={(e) => updateMeta({ descricao: e.target.value })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              Horas disponíveis por dia
              <NumInput
                key={`${v}-hpd`}
                label="Horas disponíveis por dia"
                value={sc.hoursPerDay}
                onCommit={(x) => updateSettings({ hoursPerDay: Math.min(24, x ?? 0) })}
              />
            </label>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span id="dem-unit">Demanda informada por</span>
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                aria-labelledby="dem-unit"
                value={sc.demandUnit === "semana" ? "semana" : "dia"}
                onValueChange={(x) => x && updateSettings({ demandUnit: x as "dia" | "semana" })}
              >
                <ToggleGroupItem value="dia">Dia</ToggleGroupItem>
                <ToggleGroupItem value="semana">Semana</ToggleGroupItem>
              </ToggleGroup>
            </div>
            {sc.demandUnit === "semana" && (
              <label className="flex items-center justify-between gap-3 text-sm">
                Dias trabalhados por semana
                <NumInput
                  key={`${v}-dias`}
                  label="Dias trabalhados por semana"
                  value={sc.daysPerWeek ?? 5}
                  onCommit={(x) => updateSettings({ daysPerWeek: x != null && x > 0 && x <= 7 ? x : 5 })}
                />
              </label>
            )}
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Trocar de família a cada (h)
                <span className="block text-xs text-muted-foreground">Regra da planta, ex.: 1 turno. Vazio = menor possível.</span>
              </span>
              <NumInput
                key={`${v}-troca`}
                label="Trocar de família a cada, em horas"
                allowEmpty
                placeholder="auto"
                value={sc.fixedCycleH ?? null}
                onCommit={(x) => updateSettings({ fixedCycleH: x != null && x > 0 ? x : null })}
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Segurança (h de demanda)
                <span className="block text-xs text-muted-foreground">Somada a cada buffer. Vazio = sem segurança.</span>
              </span>
              <NumInput
                key={`${v}-seg`}
                label="Segurança, em horas de demanda"
                allowEmpty
                placeholder="0"
                value={sc.safetyH ?? null}
                onCommit={(x) => updateSettings({ safetyH: x != null && x > 0 ? x : null })}
              />
            </label>
          </div>
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p className="font-semibold text-foreground">Como o app calcula</p>
            <p>Capacidade de cada máquina = 3.600 ÷ CT × OEE. As horas por dia são as horas em que a linha produz; horas extras (pausas) só entram quando informadas na máquina.</p>
            <p>Máquinas sem troca rodam contínuas, no ritmo da demanda. Máquinas com troca rodam em lotes, na sequência de menor troca; o ciclo é o menor intervalo em que todas pagam suas trocas, ou maior se um lote mínimo exigir.</p>
            <p>Cada buffer vem da diferença acumulada entre o que a máquina anterior entrega e o que a seguinte consome ao longo do ciclo.</p>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}

// ---------- página ----------
type PageNotice = {
  pending: ListKey[];
  invalid: ListKey[];
  loadingMore: ListKey | null;
  reloadError: unknown;
  onLoadMore: (k: ListKey) => void;
  onRetry: () => void;
};

type WorkbenchProps = {
  scenarioKey: string;
  draft: boolean;
  initialScenario: Scenario;
  initialMeta: Meta;
  snapshot: Snapshot;
  header: HeaderSnapshot | null;
  notice: PageNotice | null;
  saveIssue: string | null;
  onDismissIssue: () => void;
  onSaved: (r: SaveReport) => boolean;
};

function CalcPanel({ sc, fa }: { sc: Scenario; fa: FlowAnalysis }) {
  const name = (id: string) => sc.models.find((x) => x.id === id)?.name ?? id;
  const used = Object.values(fa.machines).filter((p) => p.members.length || p.missing.length);
  const driverText =
    fa.cycleH > 0
      ? `Cada máquina com troca tem o seu próprio intervalo: o menor em que uma rodada de trocas cabe na folga dela${fa.fixedCycleH ? `, ou a regra da planta (${fmtH(fa.fixedCycleH)}) quando maior` : ""}. Lote = demanda nesse intervalo. Horas extras configuradas aumentam a folga e reduzem o lote.`
      : "Nenhuma máquina precisa trocar de família: todas rodam contínuas, no ritmo da demanda.";
  return (
    <section aria-labelledby="calc-panel-title" className="space-y-4 rounded-xl border bg-card p-4">
      <div className="space-y-1">
        <h2 id="calc-panel-title" className="text-lg font-semibold">
          Como o cálculo chegou aqui
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {fa.feasible
            ? "Todas as máquinas atendem a demanda nas horas disponíveis."
            : "Há máquinas sem capacidade para a demanda. Os buffers das famílias que passam por elas não são dimensionados até isso ser resolvido."}
        </p>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">1. Carga de cada máquina</h3>
        <p className="text-xs text-muted-foreground">
          Capacidade = 3.600 ÷ CT × OEE. Carga = Σ demanda ÷ capacidade, comparada com {fmtH(fa.hoursPerDay)} por dia.
        </p>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Máquina</TableHead>
                <TableHead scope="col">Operação</TableHead>
                <TableHead scope="col" className="text-right">Carga/dia</TableHead>
                <TableHead scope="col" className="text-right">% da linha</TableHead>
                <TableHead scope="col" className="text-right">Tempo de troca por rodada</TableHead>
                <TableHead scope="col" className="text-right">Troca a cada</TableHead>
                <TableHead scope="col" className="text-right">Menor lote</TableHead>
                <TableHead scope="col">Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {used.map((p) => (
                <TableRow key={p.id}>
                  <TableHead scope="row" className="font-medium">{p.name}</TableHead>
                  <TableCell className="text-muted-foreground">{machineMode(p)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtH(p.loadH)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", p.util > 1 && "font-semibold text-red-700 dark:text-red-300")}>{fmtPct(p.util)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.cyclic ? fmtMin(p.setupPerCycleMin) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.cyclic && p.cycleH > 0 && (p.status === "ok" || p.status === "extra") ? fmtH(p.cycleH) : "—"}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {Object.keys(p.lots).length ? Object.entries(p.lots).map(([m, v]) => `${name(m)} ${fmt0(v)}`).join(" · ") : "—"}
                  </TableCell>
                  <TableCell>
                    <span className={cn("inline-block rounded-md border px-2 py-0.5 text-xs font-medium", MACHINE_STATUS[p.status].tone)}>
                      {MACHINE_STATUS[p.status].label}
                      {p.status === "extra" ? ` (${fmtH(p.extraUsedH)})` : p.status === "inviavel" ? ` (faltam ${fmtH(p.extraNeededH)})` : ""}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">2. Intervalo de troca</h3>
        <p className="text-sm">{driverText}</p>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">3. Campanhas</h3>
        <p className="text-xs text-muted-foreground">
          Famílias que passam por máquina com troca rodam em lote igual à demanda do intervalo dessa máquina. O maior lote do roteiro aparece abaixo.
        </p>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Família</TableHead>
                <TableHead scope="col" className="text-right">Demanda/dia</TableHead>
                <TableHead scope="col">Produção</TableHead>
                <TableHead scope="col" className="text-right">Lote por campanha</TableHead>
                <TableHead scope="col" className="text-right">Campanhas por dia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sc.models
                .filter((m) => m.active)
                .map((m) => {
                  const lot = fa.lots[m.id];
                  return (
                    <TableRow key={m.id}>
                      <TableHead scope="row" className="font-medium">{m.name}</TableHead>
                      <TableCell className="text-right tabular-nums">{m.demandPerDay ? fmt0(m.demandPerDay / demandDivisor(sc)) : "—"}</TableCell>
                      <TableCell>{!m.demandPerDay ? "sem demanda" : lot != null ? "em lotes" : "contínua"}</TableCell>
                      <TableCell className="text-right tabular-nums">{lot != null ? `${fmt0(lot)} pcs` : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{lot != null && (m.demandPerDay ?? 0) > 0 ? fmt2(((m.demandPerDay ?? 0) / demandDivisor(sc)) / lot) : "—"}</TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        </div>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">4. Supermercados</h3>
        <p className="text-xs text-muted-foreground">
          Capacidade = soma do que cada família precisa guardar, cada uma arredondada a contenedores: cada família tem o seu espaço no supermercado. O
          máximo simultâneo, que supõe espaço dividido entre famílias, aparece só como comparação.
        </p>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Buffer</TableHead>
                <TableHead scope="col" className="text-right">Estoque inicial</TableHead>
                <TableHead scope="col" className="text-right">Soma dos picos</TableHead>
                <TableHead scope="col" className="text-right">Máximo simultâneo</TableHead>
                <TableHead scope="col" className="text-right">Capacidade</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fa.supermarkets.map((s) => (
                <TableRow key={s.boundary}>
                  <TableHead scope="row" className="font-medium">
                    {bufferCode(sc, s.boundary)} · {sc.buffers[s.boundary]?.name}
                  </TableHead>
                  <TableCell className="text-right tabular-nums">{fmt0(Math.ceil(s.startPcs - 1e-6))} pcs</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt0(s.sumOfPeaks)} pcs</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt0(s.simultaneousPcs)} pcs</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {fmt0(s.capacityPcs)} pcs{s.containers != null ? ` · ${s.containers} cont.` : ""}
                    {s.open > 0 ? ` · ${s.open} sem cálculo` : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Sem variabilidade (quebras, refugo, oscilação de demanda): os valores são o mínimo para o plano funcionar.
      </p>
    </section>
  );
}

function NotesPanel({ value, version, onChange }: { value: string; version: number; onChange: (v: string) => void }) {
  return (
    <section aria-labelledby="notas-title" className="space-y-2 rounded-xl border bg-card p-4">
      <h2 id="notas-title" className="text-lg font-semibold">
        Anotações de discussão
      </h2>
      <p className="text-sm text-muted-foreground">
        Registre dúvidas, premissas validadas no chão de fábrica e decisões. É salvo junto com o dimensionamento.
      </p>
      <Textarea
        key={`${version}-notas`}
        aria-labelledby="notas-title"
        rows={5}
        maxLength={20000}
        defaultValue={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Ex.: 16/11 – validar com a produção se a SD80 realmente troca a cada 11 h…"
      />
    </section>
  );
}

function Workbench({
  scenarioKey,
  draft,
  initialScenario,
  initialMeta,
  snapshot,
  header,
  notice,
  saveIssue,
  onDismissIssue,
  onSaved,
}: WorkbenchProps) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const setUnsaved = useAppStore((s) => s.setUnsaved);
  const [init] = useState(() => stateKey(initialScenario, initialMeta));
  const [sc, setSc] = useState<Scenario>(() => structuredClone(initialScenario));
  const [meta, setMeta] = useState<Meta>(initialMeta);
  const [version, setVersion] = useState(0);
  const [sel, setSel] = useState<Selection>(null);
  const [showAll, setShowAll] = useState(false);
  const [mapView, setMapView] = useState<"matriz" | "fluxograma">("matriz");
  const [tab, setTab] = useState("modelos");
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);

  const fa = useMemo(() => analyzeFlow(sc), [sc]);
  const me = useMe();
  const refreshDict = useRefreshDictionary();
  const readOnly = !canEdit(me.data, meta.planta);
  const recs = useMemo(() => recommendFlow(sc, fa), [sc, fa]);
  const summary = useMemo(() => summarize(sc, fa, recs), [sc, fa, recs]);
  const edited = useMemo(() => stateKey(sc, meta) !== init, [sc, meta, init]);
  const dirty = draft || edited;
  const changeCount = useMemo(
    () =>
      dirty
        ? countChanges(sc, scenarioKey, snapshot) + headerChangeCount(header, headerFields(scenarioKey, sc, meta, summary))
        : 0,
    [dirty, sc, scenarioKey, snapshot, header, meta, summary],
  );

  useEffect(() => {
    setUnsaved(dirty);
  }, [dirty, setUnsaved]);
  useEffect(() => () => setUnsaved(false), [setUnsaved]);

  const mutate = useCallback<Mutate>(
    (fn) =>
      setSc((prev) => {
        const d = structuredClone(prev);
        fn(d);
        return d;
      }),
    [],
  );
  const updateSettings = (patch: Partial<Settings>) => mutate((d) => void Object.assign(d, patch));
  const updateMeta = (patch: Partial<Meta>) => setMeta((m) => ({ ...m, ...patch }));
  const recsByTarget = useMemo(() => {
    const map = new Map<string, Recommendation[]>();
    for (const r of recs) {
      const k = targetKey(r.target);
      map.set(k, [...(map.get(k) ?? []), r]);
    }
    return map;
  }, [recs]);

  const selBuffer = sel?.kind === "buffer" ? (fa.buffers.find((b) => b.key === sel.key) ?? null) : null;
  const selMachine = sel?.kind === "machine" ? (fa.machines[sel.id] ?? null) : null;
  const isEmpty = sc.stages.length === 0 && sc.models.length === 0 && sc.machines.length === 0;
  const where = [meta.planta.trim(), meta.celula.trim()].filter(Boolean).join(" · ");

  const focusInputs = () => {
    setTab("modelos");
    const el = document.getElementById("dados");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    el?.focus({ preventScroll: true });
  };

  const discard = async () => {
    const ok = await confirm({
      title: "Descartar as alterações não salvas?",
      description: "O dimensionamento volta ao que está gravado no SharePoint.",
      confirmLabel: "Descartar",
      destructive: true,
    });
    if (!ok) return;
    setSc(structuredClone(initialScenario));
    setMeta(initialMeta);
    setVersion((x) => x + 1);
    setSel(null);
  };

  const leave = async (e?: MouseEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (dirty) {
      const ok = await confirm({
        title: draft ? "Sair sem criar o dimensionamento?" : "Sair sem salvar?",
        description: draft ? "Nada foi gravado no SharePoint ainda." : "As alterações não salvas serão perdidas.",
        confirmLabel: "Sair",
        destructive: true,
      });
      if (!ok) return;
    }
    setUnsaved(false);
    navigate("/buffer");
  };

  const save = async () => {
    if (readOnly) return;
    if (!sc.name.trim()) {
      toast.error("Dê um nome ao dimensionamento antes de salvar.");
      setTab("parametros");
      return;
    }
    setSaving({ done: 0, total: changeCount });
    try {
      // Estudo aprovado alterado por quem não aprova volta para revisão.
      const dataChanged = stateKey(sc, { ...meta, status: initialMeta.status }) !== init;
      const toSave = meta.status === "aprovado" && dataChanged && !canApprove(me.data, meta.planta) ? { ...meta, status: "revisao" } : meta;
      if (toSave !== meta) {
        setMeta(toSave);
        toast.info("O estudo estava aprovado e foi alterado: voltou para Em revisão.");
      }
      const report = await saveDimensionamento({ key: scenarioKey, sc, meta: toSave, summary, snapshot, header }, (done, total) =>
        setSaving({ done, total }),
      );
      // O que o estudo usa e ainda não está nos cadastros da planta entra no dicionário.
      if (canAddToDictionary(me.data, toSave.planta))
        void ensureInDictionary(
          toSave.planta,
          [
            ...splitCells(toSave.celula).map((c) => ({ kind: "celula" as const, name: c })),
            ...sc.models.map((m) => ({ kind: "modelo" as const, name: m.name })),
            // linha do estudo com nome de célula é a célula inteira (não vira máquina); máquina nova só ganha célula se o estudo tem uma só
            ...sc.machines
              .filter((k) => !splitCells(toSave.celula).some((c) => c.trim().toLowerCase() === k.name.trim().toLowerCase()))
              .map((k) => ({ kind: "maquina" as const, name: k.name, parent: splitCells(toSave.celula).length === 1 ? splitCells(toSave.celula)[0] : "", oee: k.oee, changeoverMin: k.setupMin, skipIfKind: "celula" as const })),
          ],
          me.data?.name || me.data?.email || "",
        )
          .then((n) => {
            if (n > 0) toast.info(`${n} new item(s) added to Master data.`);
            void refreshDict(toSave.planta);
          })
          .catch(() => toast.error("The study was saved, but Master data could not be updated."));
      if (!onSaved(report)) setSaving(null);
    } catch {
      toast.error("Não foi possível salvar no SharePoint. Tente de novo.");
      setSaving(null);
    }
  };

  const removeModel = async (id: string) => {
    const name = sc.models.find((m) => m.id === id)?.name ?? id;
    const ok = await confirm({ title: `Remover a família ${name}?`, confirmLabel: "Remover", destructive: true });
    if (!ok) return;
    mutate((d) => {
      d.models = d.models.filter((m) => m.id !== id);
      delete d.routes[id];
      delete d.multiples[id];
      for (const k of d.machines) {
        delete k.ct[id];
        for (const key of Object.keys(k.setupOverrides)) if (key.startsWith(`${id}>`) || key.endsWith(`>${id}`)) delete k.setupOverrides[key];
      }
    });
    setSel(null);
  };

  const removeMachine = async (id: string) => {
    const name = sc.machines.find((k) => k.id === id)?.name ?? id;
    const ok = await confirm({
      title: `Remover a máquina ${name}?`,
      description: "Ela também sai do fluxo das famílias que passam por ela.",
      confirmLabel: "Remover",
      destructive: true,
    });
    if (!ok) return;
    mutate((d) => {
      d.machines = d.machines.filter((k) => k.id !== id);
      for (const key of Object.keys(d.routes)) d.routes[key] = d.routes[key].map((x) => (x === id ? null : x));
    });
    setSel(null);
  };

  const openTarget = (t: RecTarget) => {
    if (t.kind === "buffer") setSel({ kind: "buffer", key: t.key });
    else if (t.kind === "machine") setSel({ kind: "machine", id: t.id });
  };

  const noticeBox = "flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm";

  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-5 px-4 py-5 lg:px-6">
      <DictionaryLists plant={meta.planta} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to="/buffer" onClick={(e) => void leave(e)}>
                    WIP Buffer
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{draft ? "Novo dimensionamento" : sc.name || "Sem nome"}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{sc.name || "Sem nome"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {where && `${where} · `}
            {!isEmpty && (fa.cycleH > 0 ? `Trocas até a cada ${fmtH(fa.cycleH)} · ` : "Fluxo contínuo · ")}
            {plural(sc.models.filter((m) => m.active).length, "família ativa", "famílias ativas")} ·{" "}
            {plural(sc.machines.length, "máquina", "máquinas")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span aria-live="polite">
              {saving ? (
                <Badge variant="outline" className={PRIORITY_TONE.baixa.badge}>
                  Salvando {saving.done}/{saving.total}
                </Badge>
              ) : draft ? (
                <Badge variant="outline" className={PRIORITY_TONE.media.badge}>
                  Ainda não salvo · {plural(changeCount, "registro", "registros")}
                </Badge>
              ) : dirty ? (
                <Badge variant="outline" className={PRIORITY_TONE.media.badge}>
                  {plural(changeCount, "registro a salvar", "registros a salvar")}
                </Badge>
              ) : (
                <Badge variant="outline" className={MACHINE_STATUS.ok.tone}>
                  Salvo no SharePoint
                </Badge>
              )}
            </span>
            {draft ? (
              <Button variant="outline" size="sm" onClick={() => void leave()} disabled={!!saving}>
                <X aria-hidden="true" /> Cancelar
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={discard} disabled={!dirty || !!saving}>
                <Undo2 aria-hidden="true" /> Descartar
              </Button>
            )}
            {readOnly && (
              <Badge variant="outline" title="You can view but not save this plant's sizings.">
                Somente leitura
              </Badge>
            )}
            <Button size="sm" onClick={save} disabled={!dirty || !!saving || readOnly}>
              <CloudUpload aria-hidden="true" /> {draft ? "Criar no SharePoint" : "Salvar"}
            </Button>
          </div>
        </div>
      </div>

      {saveIssue && (
        <div role="alert" className={cn(noticeBox, "border-red-600/30 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200")}>
          <p>{saveIssue}</p>
          <Button variant="outline" size="sm" onClick={onDismissIssue}>
            Fechar
          </Button>
        </div>
      )}
      {notice && notice.reloadError != null && (
        <ConnectorErrorState
          error={notice.reloadError}
          connector="SharePoint"
          className="rounded-lg border py-6"
          action={
            <Button variant="outline" size="sm" onClick={notice.onRetry}>
              Tentar de novo
            </Button>
          }
        />
      )}
      {notice && notice.pending.length > 0 && (
        <div role="status" className={cn(noticeBox, "border-amber-600/30 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200")}>
          <p>
            Há mais linhas no SharePoint em {notice.pending.map((k) => LIST_LABEL[k]).join(", ")}; o cálculo ainda não as considera.
            {dirty ? " Salve ou descarte as alterações antes de carregar." : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {notice.pending.map((k) => (
              <Button
                key={k}
                variant="outline"
                size="sm"
                disabled={dirty || notice.loadingMore !== null}
                onClick={() => notice.onLoadMore(k)}
              >
                {notice.loadingMore === k ? "Carregando…" : `Carregar mais: ${LIST_LABEL[k]}`}
              </Button>
            ))}
          </div>
        </div>
      )}
      {notice && notice.invalid.length > 0 && (
        <div role="alert" className={cn(noticeBox, "border-red-600/30 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200")}>
          <p>Não foi possível preparar a próxima página de {notice.invalid.map((k) => LIST_LABEL[k]).join(", ")}.</p>
          <Button variant="outline" size="sm" onClick={notice.onRetry}>
            Tentar de novo
          </Button>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <section id="conteudo" tabIndex={-1} aria-labelledby="mapa-title" className="min-w-0 space-y-3 outline-none">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <h2 id="mapa-title" className="text-lg font-semibold">
              Mapa do fluxo
            </h2>
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={mapView}
              onValueChange={(v) => v && setMapView(v as "matriz" | "fluxograma")}
              aria-label="Forma de exibir o mapa"
            >
              <ToggleGroupItem value="matriz">Matriz</ToggleGroupItem>
              <ToggleGroupItem value="fluxograma">Fluxograma</ToggleGroupItem>
            </ToggleGroup>
            <dl className="flex flex-wrap gap-x-6 gap-y-1">
              <div>
                <dt className="text-xs text-muted-foreground">Supermercado total</dt>
                <dd className="text-sm font-semibold tabular-nums">
                  {fa.totals.containers} caixas · {fmt0(fa.totals.capacityPcs)} pcs
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Troca de família</dt>
                <dd className="text-sm font-semibold tabular-nums">{fa.cycleH > 0 ? `por máquina (até ${fmtH(fa.cycleH)})` : "sem troca"}</dd>
              </div>
              {fa.totals.infeasibleCount > 0 && (
                <div>
                  <dt className="text-xs text-muted-foreground">Inviáveis</dt>
                  <dd className="text-sm font-semibold tabular-nums text-red-700 dark:text-red-300">{fa.totals.infeasibleCount}</dd>
                </div>
              )}
              {fa.totals.undefinedCount > 0 && (
                <div>
                  <dt className="text-xs text-muted-foreground">Sem dados</dt>
                  <dd className="text-sm font-semibold tabular-nums text-red-700 dark:text-red-300">{fa.totals.undefinedCount}</dd>
                </div>
              )}
            </dl>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legenda do mapa">
            <li>Buffer: caixas no supermercado · peças</li>
            <li>Máquina: capacidade da família · carga nas horas da linha</li>
            <li className="flex items-center gap-1.5">
              <TriangleAlert className="size-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              Usa horas extras
            </li>
            <li className="flex items-center gap-1.5">
              <CircleAlert className="size-3.5 text-red-700 dark:text-red-300" aria-hidden="true" />
              Inviável ou dado faltando
            </li>
            <li className="flex items-center gap-1.5">
              <Layers className="size-3.5" aria-hidden="true" />
              Máquina compartilhada
            </li>
          </ul>
          {isEmpty ? (
            <div className="rounded-xl border bg-card">
              <EmptyState
                title="Nenhum dado de entrada"
                action={
                  <Button onClick={focusInputs}>
                    <Plus aria-hidden="true" /> Cadastrar dados de entrada
                  </Button>
                }
              />
            </div>
          ) : mapView === "fluxograma" ? (
            <FlowChart sc={sc} fa={fa} sel={sel} onSelect={setSel} />
          ) : (
            <FlowMap sc={sc} fa={fa} sel={sel} onSelect={setSel} recsByTarget={recsByTarget} />
          )}
        </section>

        <aside
          aria-labelledby="painel-title"
          className="rounded-xl border bg-card p-4 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6.5rem)] xl:overflow-y-auto"
        >
          {selBuffer ? (
            <BufferDetail
              sc={sc}
              fa={fa}
              b={selBuffer}
              recs={recsByTarget.get(`b:${selBuffer.key}`) ?? []}
              onBack={() => setSel(null)}
            />
          ) : selMachine ? (
            <MachineDetail
              sc={sc}
              fa={fa}
              p={selMachine}
              recs={recsByTarget.get(`m:${selMachine.id}`) ?? []}
              onBack={() => setSel(null)}
            />
          ) : (
            <SummaryPanel recs={recs} showAll={showAll} setShowAll={setShowAll} onOpen={openTarget} />
          )}
        </aside>
      </div>

      {!isEmpty && (
        <Tabs defaultValue="analise" className="gap-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="analise">Análise</TabsTrigger>
              <TabsTrigger value="campanha">Campanha</TabsTrigger>
            </TabsList>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <CircleHelp aria-hidden="true" /> Como calculamos?
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
                <DialogHeader>
                  <DialogTitle>Como calculamos</DialogTitle>
                </DialogHeader>
                <CalcPanel sc={sc} fa={fa} />
              </DialogContent>
            </Dialog>
          </div>
          <TabsContent value="analise">
            <AnalysisPanel sc={sc} fa={fa} />
          </TabsContent>
          <TabsContent value="campanha">
            <CampaignPanel sc={sc} fa={fa} onChange={(campaignModel, campaignQty) => updateSettings({ campaignModel, campaignQty })} />
          </TabsContent>
        </Tabs>
      )}
      <NotesPanel value={meta.anotacoes} version={version} onChange={(v) => updateMeta({ anotacoes: v })} />

      <section
        id="dados"
        tabIndex={-1}
        aria-labelledby="dados-title"
        className="scroll-mt-20 space-y-3 rounded-xl border bg-card p-4 outline-none"
      >
        <h2 id="dados-title" className="text-lg font-semibold">
          Dados de entrada
        </h2>
        <InputsEditor
          sc={sc}
          fa={fa}
          meta={meta}
          version={version}
          tab={tab}
          onTabChange={setTab}
          mutate={mutate}
          onRemoveModel={removeModel}
          onRemoveMachine={removeMachine}
          updateSettings={updateSettings}
          updateMeta={updateMeta}
        />
      </section>
    </div>
  );
}

function PageFrame({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1680px] px-4 py-5 lg:px-6">{children}</div>;
}

function NotFoundState({ title }: { title: string }) {
  return (
    <PageFrame>
      <section id="conteudo" tabIndex={-1} className="rounded-xl border bg-card outline-none">
        <EmptyState
          title={title}
          action={
            <Button asChild variant="outline">
              <Link to="/buffer">
                <ArrowLeft aria-hidden="true" /> Ver dimensionamentos
              </Link>
            </Button>
          }
        />
      </section>
    </PageFrame>
  );
}

function avisoOf(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const a = (state as Record<string, unknown>).aviso;
  return typeof a === "string" && a.trim() ? a.slice(0, 300) : null;
}

const savedMessage = (r: SaveReport) =>
  r.unconfirmed > 0
    ? `Salvo no SharePoint (${plural(r.unconfirmed, "registro", "registros")} sem confirmação de leitura).`
    : "Salvo no SharePoint.";

function ExistingLoader({ scenarioKey }: { scenarioKey: string }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const query = useQuery({
    queryKey: [...SCENARIO_QUERY_PREFIX, scenarioKey, PAGE_SIZE],
    queryFn: () => fetchScenarioData(scenarioKey),
    retry: 1,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [more, setMore] = useState<Partial<Record<ListKey, { rows: SpRow[]; continuation: Continuation<string> }>>>({});
  const [loadingMore, setLoadingMore] = useState<ListKey | null>(null);
  const [version, setVersion] = useState(0);
  const [saveIssue, setSaveIssue] = useState<string | null>(() => avisoOf(location.state));

  const loaded = useMemo(() => {
    if (!query.data) return null;
    const rows = {} as ListRows;
    const cont = {} as Record<ListKey, Continuation<string>>;
    for (const k of LIST_KEYS) {
      rows[k] = [...query.data.pages[k].rows, ...(more[k]?.rows ?? [])];
      cont[k] = more[k]?.continuation ?? query.data.pages[k].continuation;
    }
    const h = query.data.header;
    return {
      rows,
      cont,
      header: headerSnapshot(h),
      snapshot: buildSnapshot(rows),
      scenario: scenarioFromRows(rows, settingsOfHeader(h, "Dimensionamento")),
      meta: metaOfHeader(h),
    };
  }, [query.data, more]);

  const reload = async () => {
    setMore({});
    await query.refetch();
    setVersion((v) => v + 1);
  };

  const onSaved = (r: SaveReport) => {
    const problems = r.failed + r.mismatched;
    if (problems > 0) {
      setSaveIssue(
        `${plural(problems, "registro não foi salvo", "registros não foram salvos")} no SharePoint. O dimensionamento foi recarregado com o que está gravado; refaça as alterações que faltaram.`,
      );
    } else {
      setSaveIssue(null);
      toast.success(savedMessage(r));
    }
    void queryClient.invalidateQueries({ queryKey: INDEX_QUERY_PREFIX });
    void reload();
    return true;
  };

  const loadMore = async (k: ListKey) => {
    const c = loaded?.cont[k];
    if (!c || c.kind !== "available") return;
    setLoadingMore(k);
    try {
      const page = await queryClient.fetchQuery({
        queryKey: [...SCENARIO_QUERY_PREFIX, scenarioKey, PAGE_SIZE, k, c.cursor],
        queryFn: () => fetchListPage(k, scenarioKey, c.cursor),
        retry: 1,
      });
      setMore((prev) => ({
        ...prev,
        [k]: { rows: [...(prev[k]?.rows ?? []), ...page.rows], continuation: page.continuation },
      }));
      setVersion((v) => v + 1);
    } catch {
      toast.error(`Não foi possível carregar mais linhas de ${LIST_LABEL[k]}.`);
    } finally {
      setLoadingMore(null);
    }
  };

  if (query.isPending)
    return (
      <PageFrame>
        <LoadingState rows={5} />
      </PageFrame>
    );
  if (!loaded)
    return (
      <PageFrame>
        <ConnectorErrorState
          error={query.error}
          connector="SharePoint"
          action={
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          }
        />
      </PageFrame>
    );
  if (!loaded.header) return <NotFoundState title="Dimensionamento não encontrado" />;

  return (
    <Workbench
      key={version}
      scenarioKey={scenarioKey}
      draft={false}
      initialScenario={loaded.scenario}
      initialMeta={loaded.meta}
      snapshot={loaded.snapshot}
      header={loaded.header}
      saveIssue={saveIssue}
      onDismissIssue={() => setSaveIssue(null)}
      onSaved={onSaved}
      notice={{
        pending: LIST_KEYS.filter((k) => loaded.cont[k].kind === "available"),
        invalid: LIST_KEYS.filter((k) => loaded.cont[k].kind === "invalid"),
        loadingMore,
        reloadError: query.isError ? query.error : null,
        onLoadMore: (k) => void loadMore(k),
        onRetry: () => void reload(),
      }}
    />
  );
}

function DraftWorkbench({ draft, initialScenario }: { draft: DraftState; initialScenario: Scenario }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [saveIssue, setSaveIssue] = useState<string | null>(null);
  const snapshot = useMemo(() => buildSnapshot(emptyRows()), []);

  const onSaved = (r: SaveReport) => {
    if (!r.headerCreated) {
      setSaveIssue("Não foi possível criar o dimensionamento no SharePoint. Nada foi gravado; tente de novo.");
      return false;
    }
    void queryClient.invalidateQueries({ queryKey: INDEX_QUERY_PREFIX });
    const problems = r.failed + r.mismatched;
    const aviso =
      problems > 0
        ? `${plural(problems, "registro não foi salvo", "registros não foram salvos")} no SharePoint ao criar o dimensionamento. Confira os dados de entrada e salve de novo.`
        : null;
    if (!aviso) toast.success("Dimensionamento criado no SharePoint.");
    navigate(`/dimensionamentos/${draft.key}`, { replace: true, state: aviso ? { aviso } : null });
    return true;
  };

  return (
    <Workbench
      scenarioKey={draft.key}
      draft
      initialScenario={initialScenario}
      initialMeta={draft.meta}
      snapshot={snapshot}
      header={null}
      notice={null}
      saveIssue={saveIssue}
      onDismissIssue={() => setSaveIssue(null)}
      onSaved={onSaved}
    />
  );
}

function CopyDraft({ draft, sourceKey }: { draft: DraftState; sourceKey: string }) {
  const query = useQuery({
    queryKey: [...SCENARIO_QUERY_PREFIX, sourceKey, "copia", draft.key],
    queryFn: async () => {
      const [header, rows] = await Promise.all([fetchHeaderRow(sourceKey), fetchScenarioRows(sourceKey)]);
      return { header, rows };
    },
    retry: 1,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const initial = useMemo(() => {
    if (!query.data) return null;
    const settings = { ...settingsOfHeader(query.data.header, draft.name), name: draft.name };
    return scenarioFromRows(query.data.rows, settings);
  }, [query.data, draft.name]);

  if (query.isPending)
    return (
      <PageFrame>
        <LoadingState rows={5} />
      </PageFrame>
    );
  if (!query.data || !initial)
    return (
      <PageFrame>
        <ConnectorErrorState
          error={query.error}
          connector="SharePoint"
          action={
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          }
        />
      </PageFrame>
    );
  if (!query.data.header) return <NotFoundState title="O dimensionamento de origem não foi encontrado" />;
  return <DraftWorkbench draft={draft} initialScenario={initial} />;
}

function DraftLoader() {
  const location = useLocation();
  const [draft] = useState(() => parseDraftState(location.state));
  // vindo do fluxograma do Master data: etapas, famílias, máquinas e rotas já preenchidas
  const [seed] = useState(() => parseWipSeed(location.state));
  if (!draft) return <NotFoundState title="Nenhum dimensionamento em criação" />;
  if (draft.origin.kind === "copia") return <CopyDraft draft={draft} sourceKey={draft.origin.key} />;
  const settings: Settings = { name: draft.name, premise: "planilha", hoursPerDay: 22.5, maxUtil: 0.85, fixedCycleH: null, safetyH: null, demandUnit: "dia", daysPerWeek: 5, campaignModel: null, campaignQty: null };
  const initial: Scenario = seed ? { ...emptyScenario(settings), ...seed } : emptyScenario(settings);
  return <DraftWorkbench draft={draft} initialScenario={initial} />;
}

export function DimensionamentoPage() {
  const { chave = "" } = useParams();
  if (chave === DRAFT_ROUTE_KEY) return <DraftLoader />;
  if (!isScenarioKey(chave)) return <NotFoundState title="Dimensionamento não encontrado" />;
  return <ExistingLoader key={chave} scenarioKey={chave} />;
}
