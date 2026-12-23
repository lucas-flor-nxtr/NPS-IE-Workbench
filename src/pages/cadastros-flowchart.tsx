import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Link2, Maximize2, Minimize2, Scan, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { useMe } from "@/lib/access";
import { joinCells } from "@/lib/cells";
import { translate } from "@/lib/translate-en";
import type { DictItem } from "@/lib/dictionary";
import { boundsOf, edgePath, fitView, modelStyle, zoomAt, type View } from "@/lib/flow-layout";
import { usePlantStudies } from "@/lib/plant-flow";
import { allUnits, buildPlantFlow, machinesOfUnits, orderMachines, wipSeed, yamazumiPrefill, type PlantFlow, type PlantLink, type PlantMachine } from "@/lib/plant-flow-graph";
import { usePlantLinks, plantLinksKey, savePlantLinks, type StoredLink } from "@/lib/plant-links-store";
import { addLink, buildTree, isInside, layoutTree, linkProblem, parseLinks, pickIdsOf, presetExpanded, removeLink, visibleEdges, visibleOf, type PlantTree, type TNode, type VEdge } from "@/lib/plant-tree";
import { DRAFT_ROUTE_KEY, newScenarioKey } from "@/lib/scenario-store";
import { uid } from "@/lib/yamazumi-domain";
import { newYKey, saveYScenario, yListKey, type YScenario } from "@/lib/yamazumi-store";
import { cn } from "@/lib/utils";

type Level = "cells" | "machines" | "custom";
type Sel = { kind: "node" | "edge"; id: string } | null;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 1000) / 10}%`);
const MANUAL = "__manual";
const WORDS = new Set(["Yes", "No", "Whole cell", "Machine", "Shared", "Dedicated", "All"]);
const MANUAL_COLOR = "#374151";

// Antes as ligações ficavam só no navegador de quem as desenhou; agora ficam na tabela FluxoPlanta (compartilhadas).
// O que ainda existe no navegador pode ser enviado uma vez para a tabela (ver o aviso "Share").
const linksKey = (plant: string) => `nps-plant-links:${plant}`;
function loadLocalLinks(plant: string): PlantLink[] {
  try {
    return parseLinks(window.localStorage.getItem(linksKey(plant)));
  } catch {
    return [];
  }
}
function clearLocalLinks(plant: string) {
  try {
    window.localStorage.removeItem(linksKey(plant));
  } catch {
    /* sem armazenamento */
  }
}
/**
 * Fluxograma da planta no Master data: células e máquinas (a linha é só etiqueta da célula), cada nível podendo ser
 * recolhido ou aberto. As setas vêm dos estudos salvos do WIP Buffer e das ligações feitas à mão aqui (cada ligação pode
 * levar só algumas famílias); o que ainda não tem ligação fica solto.
 * Clicar mostra os dados; marcar itens permite criar um estudo já preenchido.
 */
export function PlantFlowchart({ plant, dict, canCreate }: { plant: string; dict: DictItem[]; canCreate: boolean }) {
  const studies = usePlantStudies(plant, true);
  const qc = useQueryClient();
  const me = useMe();
  const by = me.data?.name || me.data?.email || "";
  const saved = usePlantLinks(plant);
  const [links, setLinksState] = useState<PlantLink[]>([]);
  const [history, setHistory] = useState<PlantLink[][]>([]);
  const stored = useRef<StoredLink[]>([]);
  const saving = useRef(0);
  const chain = useRef<Promise<void>>(Promise.resolve());
  // as ligações compartilhadas vêm da tabela; enquanto uma gravação está em andamento a tela não é sobrescrita
  useEffect(() => {
    if (!saved.data || saving.current > 0) return;
    stored.current = saved.data;
    setLinksState(saved.data.map((s) => s.link));
  }, [saved.data, saved.dataUpdatedAt]);
  const persist = (next: PlantLink[]) => {
    saving.current++;
    chain.current = chain.current
      .then(async () => {
        stored.current = await savePlantLinks(plant, stored.current, next, by);
      })
      .catch(() => {
        toast.error("Could not save the connections. Try again.");
        void qc.invalidateQueries({ queryKey: plantLinksKey(plant) });
      })
      .finally(() => {
        saving.current--;
      });
  };
  const setLinks = (next: PlantLink[]) => {
    setHistory((h) => [...h.slice(-19), links]);
    setLinksState(next);
    persist(next);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setLinksState(prev);
    persist(prev);
    setSel(null);
  };
  // ligações que ainda estão só neste navegador (de antes da tabela compartilhada)
  const [local, setLocal] = useState<PlantLink[]>(() => loadLocalLinks(plant));
  const localNew = saved.isSuccess ? local.filter((l) => !links.some((x) => x.from === l.from && x.to === l.to)) : [];
  const shareLocal = () => {
    setLinks(localNew.reduce((acc, l) => addLink(acc, l.from, l.to, l.families), links));
    clearLocalLinks(plant);
    setLocal([]);
    toast.success("Connections shared with everyone who sees this plant.");
  };
  const dropLocal = () => {
    clearLocalLinks(plant);
    setLocal([]);
  };  const flow = useMemo(() => buildPlantFlow(studies.data ?? [], dict, links), [studies.data, dict, links]);
  const tree = useMemo(() => buildTree(flow), [flow]);
  const [level, setLevel] = useState<Level>("cells");
  const [custom, setCustom] = useState<Set<string>>(new Set());
  const expanded = useMemo(() => (level === "custom" ? custom : presetExpanded(tree, level)), [level, custom, tree]);
  const [showStudy, setShowStudy] = useState(true);
  const [sel, setSel] = useState<Sel>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [connect, setConnect] = useState(false);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [connOff, setConnOff] = useState<Set<string>>(new Set());
  const asideRef = useRef<HTMLElement>(null);
  const [create, setCreate] = useState<"wip" | "yamazumi" | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);
  const pan = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);

  const edges = useMemo(() => visibleEdges(flow, tree, expanded, { studies: showStudy }), [flow, tree, expanded, showStudy]);
  const layout = useMemo(() => layoutTree(tree, expanded, edges), [tree, expanded, edges]);
  const style = useMemo(() => new Map(flow.families.map((f, i) => [f, modelStyle(i)])), [flow.families]);
  const cellById = useMemo(() => new Map(flow.cells.map((c) => [c.id, c])), [flow.cells]);
  const machById = useMemo(() => allUnits(flow), [flow]);
  const openKey = useMemo(() => [...expanded].sort().join("|"), [expanded]);
  const sizeKey = `${Math.round(layout.width)}x${Math.round(layout.height)}`;

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setView(fitView(boundsOf([...layout.boxes.values()]), { w: r.width, h: r.height }));
  }, [layout]);
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  }, [fit]);
  // reenquadra ao abrir/recolher, entrar em tela cheia ou terminar de carregar (não a cada ligação nova)
  useEffect(() => {
    const id = window.requestAnimationFrame(() => fitRef.current());
    return () => window.cancelAnimationFrame(id);
  }, [openKey, showStudy, full, studies.isSuccess, sizeKey]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (!fitted.current && el.clientWidth > 0) {
        fitted.current = true;
        fitRef.current();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [studies.isLoading]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => zoomAt(v, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [studies.isLoading]);

  useEffect(() => {
    if (sel) asideRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sel]);

  if (studies.isLoading) return <LoadingState />;
  if (studies.error) return <ConnectorErrorState error={studies.error} connector="SharePoint" className="rounded-lg border py-6" />;

  const zoomBy = (f: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setView((v) => zoomAt(v, r.width / 2, r.height / 2, f));
  };
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    pan.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (p) setView((v) => ({ ...v, x: p.vx + (e.clientX - p.sx), y: p.vy + (e.clientY - p.sy) }));
  };
  const onUp = () => {
    pan.current = null;
  };
  const flip = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };
  const toggleMany = <T,>(set: Set<T>, vs: T[]) => {
    const n = new Set(set);
    if (vs.every((v) => n.has(v))) for (const v of vs) n.delete(v);
    else for (const v of vs) n.add(v);
    return n;
  };
  const nodeName = (id: string) => tree.nodes.get(id)?.name ?? id;
  const toggleOpen = (id: string) => {
    setCustom(flip(expanded, id));
    setLevel("custom");
    setSel(null);
  };
  const clickNode = (id: string) => {
    if (!connect) {
      setSel((s) => (s?.kind === "node" && s.id === id ? null : { kind: "node", id }));
      return;
    }
    if (!linkFrom || linkFrom === id) {
      setLinkFrom(linkFrom === id ? null : id);
      return;
    }
    // clicar de novo no mesmo par origem → destino desfaz a ligação
    if (links.some((l) => l.from === linkFrom && l.to === id)) {
      setLinks(removeLink(links, linkFrom, id));
      toast.success(`Connection removed: ${nodeName(linkFrom)} → ${nodeName(id)}`);
      setLinkFrom(null);
      return;
    }
    const problem = linkProblem(tree, linkFrom, id);
    if (problem) {
      toast.error(problem === "nested" ? "A cell and the machines inside it cannot be connected to each other." : "Choose two different items.");
      return;
    }
    const chosen = flow.families.filter((f) => !connOff.has(f));
    if (flow.families.length > 0 && chosen.length === 0) {
      toast.error("Choose at least one family for the connection.");
      return;
    }
    setLinks(addLink(links, linkFrom, id, chosen.length === flow.families.length ? undefined : chosen));
    toast.success(`Connected ${nodeName(linkFrom)} → ${nodeName(id)}`);
    setLinkFrom(null);
  };
  const famsOf = (n: TNode): string[] => {
    if (n.kind === "cell") return cellById.get(n.id.slice(2))?.families ?? [];
    return machById.get(n.id.slice(2))?.families ?? [];
  };
  const pickOf = (id: string) => pickIdsOf(flow, tree, expanded, id);
  const picks = orderMachines(flow, [...picked]);
  const yamMachines = machinesOfUnits(flow, picks);
  const related = (() => {
    if (sel?.kind !== "node") return null;
    const vis = visibleOf(tree, expanded, sel.id);
    const out = new Set<string>([vis]);
    for (const e of edges)
      if (e.from === vis || e.to === vis) {
        out.add(e.from);
        out.add(e.to);
      }
    return out;
  })();
  // com famílias ocultas na legenda, o que só passa por famílias ocultas fica esmaecido
  const famFaded = (n: TNode) => {
    const fs = famsOf(n);
    return hidden.size > 0 && fs.length > 0 && fs.every((x) => hidden.has(x));
  };
  const usage = (n: TNode) => (famsOf(n).length > 1 ? "Shared" : famsOf(n).length === 1 ? "Dedicated" : "");
  const dimmed = (id: string) => related != null && !related.has(id) && !related.has([...related].find((r) => isInside(tree, id, r)) ?? "");
  const empty = tree.nodes.size === 0;
  const noLinks = edges.length === 0;
  const frameIds = [...layout.frames].sort((a, b) => (layout.depth.get(a) ?? 0) - (layout.depth.get(b) ?? 0));
  const cardIds = [...layout.boxes.keys()].filter((id) => !layout.frames.has(id));
  const checkboxOf = (id: string, cls: string) => {
    if (!canCreate) return null;
    const ids = pickOf(id);
    return (
      <input
        type="checkbox"
        aria-label={`Add ${nodeName(id)} to the selection`}
        className={cn("size-3.5", cls)}
        checked={ids.length > 0 && ids.every((i) => picked.has(i))}
        disabled={ids.length === 0}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={() => setPicked((s) => toggleMany(s, ids))}
      />
    );
  };

  return (
    <div className={cn("space-y-3", full && "fixed inset-0 z-50 flex flex-col overflow-auto bg-background p-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup type="single" size="sm" variant="outline" value={level === "custom" ? "" : level} onValueChange={(v) => {
              if (!v) return;
              setLevel(v as Level);
              setSel(null);
            }} aria-label="Flowchart level">
            <ToggleGroupItem value="cells">Cells</ToggleGroupItem>
            <ToggleGroupItem value="machines">Machines</ToggleGroupItem>
          </ToggleGroup>
          {canCreate && (
            <Button
              type="button"
              variant={connect ? "default" : "outline"}
              size="sm"
              aria-pressed={connect}
              onClick={() => {
                setConnect((c) => !c);
                setLinkFrom(null);
                setSel(null);
              }}
            >
              <Link2 aria-hidden="true" /> {connect ? "Done connecting" : "Connect"}
            </Button>
          )}
          {canCreate && (history.length > 0 || connect) && (
            <Button type="button" variant="outline" size="sm" disabled={history.length === 0} title="Undo the last change to the connections" onClick={undo}>
              <Undo2 aria-hidden="true" /> Undo
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" aria-pressed={showStudy} title="Show or hide the links that come from saved studies" onClick={() => setShowStudy((s) => !s)} className={cn(!showStudy && "text-muted-foreground")}>
            Study links
          </Button>
          <ul className="flex flex-wrap items-center gap-1.5" aria-label="Families in the flowchart">
            {flow.families.map((f) => {
              const st = style.get(f)!;
              const off = hidden.has(f);
              return (
                <li key={f}>
                  <button
                    type="button"
                    aria-pressed={!off}
                    title={off ? "Show this family" : "Hide this family"}
                    onClick={() => setHidden((h) => flip(h, f))}
                    className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring", off ? "text-muted-foreground line-through opacity-60" : "bg-card")}
                  >
                    <svg width="26" height="8" aria-hidden="true">
                      <line x1="1" x2="25" y1="4" y2="4" stroke={st.color} strokeWidth="3" strokeDasharray={st.dash} strokeLinecap="round" />
                    </svg>
                    <span data-no-translate>{f}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out" title="Zoom out">
            <ZoomOut aria-hidden="true" />
          </Button>
          <span className="w-10 text-center text-xs tabular-nums text-muted-foreground">{Math.round(view.k * 100)}%</span>
          <Button type="button" variant="outline" size="sm" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in">
            <ZoomIn aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={fit} title="Fit the flowchart to the screen">
            <Scan aria-hidden="true" /> Fit
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setFull((f) => !f)}>
            {full ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />} {full ? "Exit full screen" : "Full screen"}
          </Button>
        </div>
      </div>

      {saved.isError && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Could not load the shared connections. The links that come from saved studies are still shown.
        </p>
      )}
      {canCreate && localNew.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <span>{`${localNew.length} connection${localNew.length > 1 ? "s" : ""} drawn earlier exist only in this browser.`}</span>
          <span className="flex gap-2">
            <Button type="button" size="sm" onClick={shareLocal}>
              Share
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={dropLocal}>
              Discard
            </Button>
          </span>
        </div>
      )}
      {connect && flow.families.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Families on the new connection:</span>
          <ul className="flex flex-wrap gap-1.5" aria-label="Families on the new connection">
            {flow.families.map((f) => {
              const on = !connOff.has(f);
              const st = style.get(f)!;
              return (
                <li key={f}>
                  <button type="button" aria-pressed={on} onClick={() => setConnOff((s) => flip(s, f))} className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium focus-visible:outline-2 focus-visible:outline-ring", on ? "bg-card" : "text-muted-foreground line-through opacity-60")}>
                    <svg width="22" height="8" aria-hidden="true">
                      <line x1="1" x2="21" y1="4" y2="4" stroke={st.color} strokeWidth="3" strokeDasharray={st.dash} strokeLinecap="round" />
                    </svg>
                    <span data-no-translate>{f}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {connect
          ? linkFrom
            ? `Connecting from ${nodeName(linkFrom)}: click the destination, or click it again to cancel.`
            : "Connect mode: click the origin, then the destination. Click the same pair again to remove the connection. Connections are shared with everyone who sees this plant."
          : `Arrows come from the routes of ${studies.data?.length ?? 0} saved WIP Buffer study(ies) and from the connections you draw. Items without a connection stay loose inside their group.`}
        {!connect && noLinks && !empty ? " Nothing is connected yet: use Connect to draw the flow." : ""}
      </p>

      <div className={cn("grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]", full && "min-h-0 flex-1")}>
        <div
          ref={box}
          role="group"
          aria-label="Plant flowchart"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className={cn("relative touch-none overflow-hidden rounded-xl border bg-muted/20 select-none", pan.current ? "cursor-grabbing" : connect ? "cursor-crosshair" : "cursor-grab", full ? "h-full min-h-[60vh]" : "h-[560px]")}
          style={{ backgroundImage: "radial-gradient(circle, rgba(120,120,120,0.22) 1px, transparent 1px)", backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        >
          {empty ? (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Nothing to show yet: add cells and machines or save a WIP Buffer study.</p>
          ) : (
            <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
              {frameIds.map((id) => {
                const f = layout.boxes.get(id)!;
                const n = tree.nodes.get(id)!;
                const selected = sel?.kind === "node" && sel.id === id;
                return (
                  <div key={id} className={cn("absolute rounded-lg border border-dashed bg-background/40 transition-opacity", famFaded(n) && "opacity-40")} style={{ left: f.x, top: f.y, width: f.w, height: f.h }}>
                    <div className="absolute top-1 right-2 left-1 flex items-center gap-1">
                      <button type="button" aria-label={`Collapse ${n.name}`} title="Collapse" onPointerDown={(e) => e.stopPropagation()} onClick={() => toggleOpen(id)} className="rounded p-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                        <ChevronDown className="size-4" aria-hidden="true" />
                      </button>
                      <span className="text-[10px] uppercase text-muted-foreground">Cell</span>
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => clickNode(id)}
                        className={cn("min-w-0 flex-1 truncate rounded px-1 text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring", (selected || linkFrom === id) && "bg-primary text-primary-foreground")}
                        data-no-translate
                      >
                        {n.name}
                      </button>
                      {usage(n) && <span className="shrink-0 rounded-full border px-1.5 text-[10px] text-muted-foreground">{usage(n)}</span>}
                      {checkboxOf(id, "shrink-0")}
                    </div>
                  </div>
                );
              })}
              <svg className="absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true">
                <defs>
                  {flow.families.map((f) => (
                    <marker key={f} id={`pf-arrow-${flow.families.indexOf(f)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M 0 0 L 10 5 L 0 10 z" fill={style.get(f)?.color} />
                    </marker>
                  ))}
                  <marker id="pf-arrow-manual" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={MANUAL_COLOR} />
                  </marker>
                </defs>
                {edges.map((e) => {
                  const a = layout.boxes.get(e.from);
                  const b = layout.boxes.get(e.to);
                  const lanes = [...e.families.filter((f) => !hidden.has(f)), ...(e.plainManual ? [MANUAL] : [])];
                  if (!a || !b || !lanes.length) return null;
                  const dim = related != null && !(related.has(e.from) && related.has(e.to));
                  const selectedEdge = sel?.kind === "edge" && sel.id === e.id;
                  return (
                    <g key={e.id} className={cn("transition-opacity", dim && "opacity-15")}>
                      {lanes.map((f, i) => {
                        const isM = f === MANUAL;
                        const st = isM ? null : style.get(f)!;
                        return (
                          <path
                            key={f}
                            d={edgePath(a, b, i, lanes.length)}
                            fill="none"
                            stroke={isM ? MANUAL_COLOR : st!.color}
                            strokeWidth={selectedEdge ? 3.6 : 2.4}
                            strokeDasharray={isM ? undefined : st!.dash}
                            strokeLinecap="round"
                            markerEnd={`url(#${isM ? "pf-arrow-manual" : `pf-arrow-${flow.families.indexOf(f)}`})`}
                          />
                        );
                      })}
                      <path
                        d={edgePath(a, b, (lanes.length - 1) / 2, 1)}
                        fill="none"
                        stroke="transparent"
                        strokeWidth="20"
                        className="cursor-pointer"
                        style={{ pointerEvents: "stroke" }}
                        onPointerDown={(ev) => ev.stopPropagation()}
                        onClick={() => setSel(selectedEdge ? null : { kind: "edge", id: e.id })}
                      >
                        <title>{`${nodeName(e.from)} → ${nodeName(e.to)}${e.families.length ? ` · ${e.families.join(", ")}` : ""}`}</title>
                      </path>
                    </g>
                  );
                })}
              </svg>
              {cardIds.map((id) => {
                const b = layout.boxes.get(id)!;
                const n = tree.nodes.get(id)!;
                const selected = sel?.kind === "node" && sel.id === id;
                const loose = layout.loose.has(id);
                const cell = n.kind === "cell" ? cellById.get(id.slice(2)) : undefined;
                const mach: PlantMachine | undefined = n.kind === "machine" ? machById.get(id.slice(2)) : undefined;
                const fams = famsOf(n);
                const canOpen = n.children.length > 0;
                return (
                  <div key={id} className={cn("absolute transition-opacity", (dimmed(id) || famFaded(n)) && "opacity-30")} style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => clickNode(id)}
                      aria-pressed={selected}
                      className={cn(
                        "flex h-full w-full flex-col justify-between rounded-md border bg-card px-2 py-1.5 pr-12 text-left shadow-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                        selected && "border-primary ring-2 ring-primary",
                        linkFrom === id && "ring-2 ring-amber-500",
                        loose && "border-dashed opacity-90",
                      )}
                    >
                      <span className="truncate text-[13px] font-semibold" data-no-translate>
                        {n.name}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {cell
                          ? `${cell.machines.length} machine(s)`
                          : mach
                            ? `OEE ${pct(mach.oee)} · C/O ${mach.changeoverMin ?? "—"} min`
                            : ""}
                      </span>
                      <span className="flex items-center gap-1" aria-hidden="true">
                        {fams.slice(0, 8).map((f) => (
                          <span key={f} className="h-1.5 w-4 rounded-full" style={{ background: style.get(f)?.color, opacity: hidden.has(f) ? 0.25 : 1 }} />
                        ))}
                        {usage(n) && <span className="ml-1 text-[10px] text-muted-foreground">{usage(n)}</span>}
                        {loose && <span className="ml-1 text-[10px] text-muted-foreground">unconnected</span>}
                      </span>
                    </button>
                    {canOpen && (
                      <button type="button" aria-label={`Expand ${n.name}`} title="Expand" onPointerDown={(e) => e.stopPropagation()} onClick={() => toggleOpen(id)} className="absolute top-1 right-6 rounded p-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </button>
                    )}
                    {checkboxOf(id, "absolute top-1.5 right-1.5")}
                  </div>
                );
              })}
            </div>
          )}
          <p className="pointer-events-none absolute right-3 bottom-2 rounded bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground">Drag the background to move · Ctrl + mouse wheel to zoom · click an item for its data</p>
        </div>

        <aside ref={asideRef} aria-label="Selected item" className="space-y-4 rounded-xl border bg-card p-4">
          <Detail flow={flow} tree={tree} edges={edges} sel={sel} canEdit={canCreate} onClear={() => setSel(null)} onRemove={(l) => setLinks(removeLink(links, l.from, l.to))} />
          <Basket flow={flow} units={picks} yamTotal={yamMachines.length} canCreate={canCreate} onClear={() => setPicked(new Set())} onCreate={setCreate} />
        </aside>
      </div>

      {create && <CreateDialog kind={create} plant={plant} flow={flow} machineIds={picks} onClose={() => setCreate(null)} />}
    </div>
  );
}

function Detail({ flow, tree, edges, sel, canEdit, onClear, onRemove }: { flow: PlantFlow; tree: PlantTree; edges: VEdge[]; sel: Sel; canEdit: boolean; onClear: () => void; onRemove: (l: PlantLink) => void }) {
  if (!sel) return <p className="text-sm text-muted-foreground">Click a cell, a machine or an arrow to see its data. Tick the box on the items you want to take into a study.</p>;
  const nm = (id: string) => tree.nodes.get(id)?.name ?? id;
  const row = (k: string, v: string) => (
    <div className="flex items-baseline justify-between gap-3 border-b py-1 text-sm last:border-0">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right tabular-nums" {...(WORDS.has(v) ? {} : { "data-no-translate": true })}>
        {v}
      </dd>
    </div>
  );
  if (sel.kind === "edge") {
    const e = edges.find((x) => x.id === sel.id);
    if (!e) return null;
    return (
      <section className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold" data-no-translate>
            {nm(e.from)} → {nm(e.to)}
          </h3>
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            Close
          </Button>
        </div>
        <dl>
          {row("Families", e.families.join(", ") || (e.plainManual ? "All" : "—"))}
          {row("Drawn by hand", e.manual.length ? "Yes" : "No")}
        </dl>
        <div>
          <h4 className="mt-2 text-xs font-medium text-muted-foreground">Appears in studies</h4>
          {e.studies.length ? (
            <ul className="text-sm" data-no-translate>
              {e.studies.map((s) => (
                <li key={s.key} className="truncate">
                  {s.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None yet.</p>
          )}
        </div>
        {canEdit && e.manual.length > 0 && (
          <div className="space-y-1.5">
            {e.manual.map((l) => (
              <Button key={`${l.from}>${l.to}`} type="button" size="sm" variant="outline" className="w-full justify-start" onClick={() => { onRemove(l); onClear(); }}>
                {`Remove connection: ${nm(l.from)} → ${nm(l.to)}`}
              </Button>
            ))}
            <p className="text-xs text-muted-foreground">Shared with everyone who sees this plant.</p>
          </div>
        )}
      </section>
    );
  }
  const node = tree.nodes.get(sel.id);
  if (!node) return null;
  const cell = node.kind === "cell" ? flow.cells.find((c) => c.id === sel.id.slice(2)) : undefined;
  const mach: PlantMachine | undefined = node.kind === "machine" ? allUnits(flow).get(sel.id.slice(2)) : undefined;
  const studies = (cell ?? mach)?.studies ?? [];
  const cellOfMach = mach ? flow.cells.find((c) => c.id === mach.cell) : undefined;
  const mine = flow.links.filter((l) => l.from === sel.id || l.to === sel.id);
  const near = (id: string, e: "from" | "to") => flow.machineEdges.filter((x) => x[e === "from" ? "to" : "from"] === id).map((x) => allUnits(flow).get(x[e])?.name ?? x[e]);
  const fams = cell?.families ?? mach?.families ?? [...new Set(node.children.flatMap((c) => flow.cells.find((x) => x.id === c.slice(2))?.families ?? []))];
  return (
    <section className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-semibold" data-no-translate>
          {node.name}
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          Close
        </Button>
      </div>
      <dl>
        {cell && row("Machines", String(cell.machines.length))}
        {cell && row("Used as a stage", cell.unit ? "Yes" : "No")}
        {mach && row("Type", mach.isCell ? "Whole cell" : "Machine")}
        {mach && row("Cell", cellOfMach?.name || "—")}
        {mach && row("OEE", pct(mach.oee))}
        {mach && row("Changeover (min)", mach.changeoverMin == null ? "—" : String(mach.changeoverMin))}
        {mach && row("Stations", String(mach.def?.stations ?? 1))}
        {row("Families", fams.join(", ") || "—")}
        {fams.length > 0 && row("Use", fams.length > 1 ? "Shared" : "Dedicated")}
        {mach && row("Comes after", near(mach.id, "from").join(", ") || "—")}
        {mach && row("Goes to", near(mach.id, "to").join(", ") || "—")}
      </dl>
      {mach && Object.keys(mach.def?.ct ?? {}).length > 0 && (
        <div>
          <h4 className="mt-2 text-xs font-medium text-muted-foreground">Cycle time per family (s)</h4>
          <dl>{Object.entries(mach.def!.ct).map(([f, v]) => row(f, String(Math.round(v * 100) / 100)))}</dl>
        </div>
      )}
      <div>
        <h4 className="mt-2 text-xs font-medium text-muted-foreground">Appears in studies</h4>
        {studies.length ? (
          <ul className="text-sm" data-no-translate>
            {studies.map((s) => (
              <li key={s.key} className="truncate">
                {s.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None yet.</p>
        )}
      </div>
      {mine.length > 0 && (
        <div>
          <h4 className="mt-2 text-xs font-medium text-muted-foreground">Connections you drew</h4>
          <ul className="space-y-1">
            {mine.map((l) => (
              <li key={`${l.from}>${l.to}`} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate" data-no-translate>
                  {nm(l.from)} → {nm(l.to)}
                  {l.families?.length ? ` · ${l.families.join(", ")}` : ""}
                </span>
                {canEdit && (
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove connection: ${nm(l.from)} → ${nm(l.to)}`} title="Remove connection" onClick={() => onRemove(l)}>
                    <X aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Basket({
  flow,
  units,
  yamTotal,
  canCreate,
  onClear,
  onCreate,
}: {
  flow: PlantFlow;
  units: string[];
  yamTotal: number;
  canCreate: boolean;
  onClear: () => void;
  onCreate: (k: "wip" | "yamazumi") => void;
}) {
  if (!canCreate) return null;
  const all = allUnits(flow);

  const count = units.length;
  const total = units.length;
  return (
    <section className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Take into a study</h3>
      {count === 0 ? (
        <p className="text-sm text-muted-foreground">Tick cells or machines in the flowchart, then create a pre-filled study.</p>
      ) : (
        <>
          <p className="text-sm">
            {units.map((u, i) => (
              <span key={u}>
                {i > 0 && ", "}
                <span data-no-translate>{all.get(u)?.name ?? u}</span>
                {all.get(u)?.isCell && " (cell)"}
              </span>
            ))}
          </p>
          <p className="text-xs text-muted-foreground">{`${total} item(s) will be copied with their OEE, changeover, families and cycle times.`}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={total === 0} onClick={() => onCreate("wip")}>
              New WIP Buffer study
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={yamTotal === 0} title={yamTotal === 0 ? "A Yamazumi scenario needs machines: a whole cell without machines cannot be used." : undefined} onClick={() => onCreate("yamazumi")}>
              New Yamazumi scenario
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onClear}>
              Clear
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function CreateDialog({ kind, plant, flow, machineIds, onClose }: { kind: "wip" | "yamazumi"; plant: string; flow: PlantFlow; machineIds: string[]; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useMe();
  const by = me.data?.name || me.data?.email || "";
  const units = allUnits(flow);
  const mach = machineIds.map((i) => units.get(i)!).filter(Boolean);
  const yamCount = machinesOfUnits(flow, machineIds).length;
  const cellIds = [...new Set(mach.map((m) => m.cell).filter(Boolean))];
  const cellNames = cellIds.map((c) => flow.cells.find((x) => x.id === c)?.name ?? c);
  const [name, setName] = useState(translate(`${cellNames.join(" + ") || "Flow"} — from Master data`).slice(0, 120));
  const [cell, setCell] = useState(cellNames[0] ?? "");
  const [busy, setBusy] = useState(false);

  const go = async () => {
    if (!name.trim()) return void toast.error("Enter a name.");
    if (kind === "wip") {
      const seed = wipSeed(flow, machineIds);
      navigate(`/dimensionamentos/${DRAFT_ROUTE_KEY}`, {
        state: {
          rascunho: {
            key: newScenarioKey(),
            name: name.trim(),
            meta: { planta: plant, celula: joinCells(cellNames), descricao: translate("Created from the Master data flowchart. Cycle times, OEE and changeover were copied from saved studies: check them and enter the demand."), anotacoes: "", status: "rascunho" },
            origin: { kind: "vazio" },
          },
          seed,
        },
      });
      return;
    }
    if (!cell.trim()) return void toast.error("Choose a cell for the scenario.");
    setBusy(true);
    try {
      const key = newYKey();
      const pre = yamazumiPrefill(flow, machineIds, uid, cell);
      const sc: YScenario = { key, plant, line: "", cell: cell.trim(), name: name.trim(), description: translate("Created from the Master data flowchart: machine times were copied from saved studies; add the operator work elements."), status: "rascunho", revision: 1, lineage: key, targetCt: null, data: pre.data, ctSeconds: null, efficiency: null, modifiedBy: by, modified: "" };
      await saveYScenario(sc, by);
      void qc.invalidateQueries({ queryKey: yListKey(plant) });
      navigate(`/yamazumi/${key}`);
    } catch {
      toast.error("Could not create in SharePoint. Try again.");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "wip" ? "New WIP Buffer study from the flowchart" : "New Yamazumi scenario from the flowchart"}</DialogTitle>
          <DialogDescription>
            {kind === "wip"
              ? `${mach.length} item(s) become stages in process order, with their families, routes, OEE, changeover and cycle times. Nothing is saved until you save the study.`
              : `${yamCount} machine(s) become machine-time elements with their cycle times per family. You add the operator work in the scenario.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pf-name">Name</Label>
            <Input id="pf-name" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />
          </div>
          {kind === "yamazumi" && (
            <div className="space-y-1.5">
              <Label htmlFor="pf-cell">Cell</Label>
              <NativeSelect id="pf-cell" value={cell} onChange={(e) => setCell(e.target.value)} className="w-full">
                {(cellNames.length ? cellNames : flow.cells.map((c) => c.name)).map((c) => (
                  <NativeSelectOption key={c} value={c}>
                    {c}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void go()}>
            {busy ? "Creating…" : kind === "wip" ? "Open draft" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
