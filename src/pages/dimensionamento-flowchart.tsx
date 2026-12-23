import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CircleAlert, Layers, Maximize2, Minimize2, RotateCcw, Scan, TriangleAlert, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bufferCode, fmt0, fmtPct, type Scenario } from "@/lib/buffer-engine";
import type { FlowAnalysis, MachineStatus } from "@/lib/flow-engine";
import { boundsOf, buildFlowGraph, edgePath, fitView, modelStyle, zoomAt, type Box, type FlowEdge, type FlowNode, type View } from "@/lib/flow-layout";
import { cn } from "@/lib/utils";

export type FlowSelection = { kind: "buffer"; key: string } | { kind: "machine"; id: string } | null;

const STATUS_BORDER: Record<MachineStatus, string> = {
  ok: "border-border",
  extra: "border-amber-600/60",
  inviavel: "border-red-600/60",
  dados: "border-red-600/60",
  "sem-uso": "border-border opacity-70",
};

type Pos = Record<string, { x: number; y: number }>;
const storeKey = (name: string) => `nps-flowchart:${name}`;
function loadPos(name: string): Pos {
  try {
    const raw = JSON.parse(localStorage.getItem(storeKey(name)) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Pos) : {};
  } catch {
    return {};
  }
}

/**
 * Fluxograma do processo: máquinas em colunas por etapa, supermercados entre elas e uma linha de cor por família.
 * Arrastar o fundo move a tela, Ctrl + roda do mouse (ou os botões) dá zoom e os blocos podem ser reorganizados
 * (a posição fica salva neste navegador). Clicar numa máquina ou numa linha abre o mesmo detalhe da matriz.
 */
export function FlowChart({ sc, fa, sel, onSelect }: { sc: Scenario; fa: FlowAnalysis; sel: FlowSelection; onSelect: (s: FlowSelection) => void }) {
  const graph = useMemo(() => buildFlowGraph(sc, fa), [sc, fa]);
  const models = useMemo(() => sc.models.filter((m) => m.active), [sc.models]);
  const style = useMemo(() => new Map(sc.models.map((m, i) => [m.id, modelStyle(i)])), [sc.models]);
  const [pos, setPos] = useState<Pos>(() => loadPos(sc.name));
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);
  const pan = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);

  const placed: FlowNode[] = useMemo(() => graph.nodes.map((n) => (pos[n.id] ? { ...n, ...pos[n.id] } : n)), [graph.nodes, pos]);
  const byId = useMemo(() => new Map(placed.map((n) => [n.id, n])), [placed]);

  useEffect(() => {
    try {
      if (Object.keys(pos).length) localStorage.setItem(storeKey(sc.name), JSON.stringify(pos));
      else localStorage.removeItem(storeKey(sc.name));
    } catch {
      /* sem armazenamento: a posição vale só nesta sessão */
    }
  }, [pos, sc.name]);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setView(fitView(boundsOf(placed), { w: r.width, h: r.height }));
  }, [placed]);
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  }, [fit]);

  // ajusta ao abrir e quando o tamanho da área muda (tela cheia, janela)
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
  }, []);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => fitRef.current());
    return () => window.cancelAnimationFrame(id);
  }, [full]);

  // Ctrl (ou ⌘) + roda do mouse dá zoom; a roda sozinha continua rolando a página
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
  }, []);

  const zoomBy = (f: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setView((v) => zoomAt(v, r.width / 2, r.height / 2, f));
  };

  const onBgDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    pan.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBgMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (p) setView((v) => ({ ...v, x: p.vx + (e.clientX - p.sx), y: p.vy + (e.clientY - p.sy) }));
  };
  const onBgUp = () => {
    pan.current = null;
  };

  const onNodeDown = (e: ReactPointerEvent<HTMLButtonElement>, n: FlowNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    drag.current = { id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onNodeMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    setPos((p) => ({ ...p, [d.id]: { x: d.ox + dx / view.k, y: d.oy + dy / view.k } }));
  };
  const onNodeUp = () => {
    justDragged.current = !!drag.current?.moved;
    drag.current = null;
  };
  const clickNode = (n: FlowNode) => {
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    if (n.kind === "machine") onSelect(sel?.kind === "machine" && sel.id === n.ref ? null : { kind: "machine", id: n.ref });
  };

  const selNode = sel?.kind === "machine" ? `m:${sel.id}` : null;
  const touches = (e: FlowEdge) => (sel?.kind === "buffer" ? e.bufferKey === sel.key : selNode ? e.from === selNode || e.to === selNode : true);
  // com algo selecionado, só ele e o que se liga a ele ficam em destaque
  const related = useMemo(() => {
    if (!sel) return null;
    const out = new Set<string>(selNode ? [selNode] : []);
    for (const e of graph.edges) {
      if (sel.kind === "buffer" ? e.bufferKey === sel.key : e.from === selNode || e.to === selNode) {
        out.add(e.from);
        out.add(e.to);
      }
    }
    return out;
  }, [sel, selNode, graph.edges]);
  const visible = (e: FlowEdge) => !hidden.has(e.modelId);
  const toggle = (id: string) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const moved = Object.keys(pos).length > 0;

  const path = (e: FlowEdge) => {
    const a: Box | undefined = byId.get(e.from);
    const b: Box | undefined = byId.get(e.to);
    return a && b ? edgePath(a, b, e.lane, e.lanes) : "";
  };

  return (
    <div className={cn("space-y-2", full && "fixed inset-0 z-50 flex flex-col bg-background p-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap items-center gap-1.5" aria-label="Famílias no fluxograma">
          {models.map((m) => {
            const st = style.get(m.id) ?? modelStyle(0);
            const off = hidden.has(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  aria-pressed={!off}
                  onClick={() => toggle(m.id)}
                  title={off ? "Mostrar esta família" : "Esconder esta família"}
                  className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring", off ? "text-muted-foreground line-through opacity-60" : "bg-card")}
                >
                  <svg width="26" height="8" aria-hidden="true">
                    <line x1="1" x2="25" y1="4" y2="4" stroke={st.color} strokeWidth="3" strokeDasharray={st.dash} strokeLinecap="round" />
                  </svg>
                  <span data-no-translate>{m.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => zoomBy(1 / 1.25)} aria-label="Diminuir o zoom" title="Diminuir o zoom">
            <ZoomOut aria-hidden="true" />
          </Button>
          <span className="w-10 text-center text-xs tabular-nums text-muted-foreground">{Math.round(view.k * 100)}%</span>
          <Button type="button" variant="outline" size="sm" onClick={() => zoomBy(1.25)} aria-label="Aumentar o zoom" title="Aumentar o zoom">
            <ZoomIn aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={fit} title="Ajustar o fluxograma à tela">
            <Scan aria-hidden="true" /> Ajustar
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={!moved} onClick={() => setPos({})} title="Volta os blocos para a posição automática">
            <RotateCcw aria-hidden="true" /> Posição original
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setFull((f) => !f)}>
            {full ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />} {full ? "Sair da tela cheia" : "Tela cheia"}
          </Button>
        </div>
      </div>

      <div
        ref={box}
        role="group"
        aria-label="Fluxograma do processo"
        onPointerDown={onBgDown}
        onPointerMove={onBgMove}
        onPointerUp={onBgUp}
        onPointerCancel={onBgUp}
        className={cn("relative touch-none overflow-hidden rounded-xl border bg-muted/20 select-none", pan.current ? "cursor-grabbing" : "cursor-grab", full ? "min-h-0 flex-1" : "h-[560px]")}
        style={{ backgroundImage: "radial-gradient(circle, rgba(120,120,120,0.22) 1px, transparent 1px)", backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      >
        <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true">
            <defs>
              {models.map((m) => (
                <marker key={m.id} id={`fc-arrow-${m.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={style.get(m.id)?.color} />
                </marker>
              ))}
            </defs>
            {graph.edges.filter(visible).map((e) => {
              const st = style.get(e.modelId) ?? modelStyle(0);
              const d = path(e);
              const dim = !touches(e);
              return (
                <g key={e.id} opacity={dim ? 0.18 : 1}>
                  <path d={d} fill="none" stroke={st.color} strokeWidth={sel?.kind === "buffer" && e.bufferKey === sel.key ? 4 : 2.5} strokeDasharray={st.dash} strokeLinecap="round" markerEnd={`url(#fc-arrow-${e.modelId})`} />
                  {/* faixa larga e invisível para facilitar o clique na linha */}
                  <path d={d} fill="none" stroke="transparent" strokeWidth="14" className="pointer-events-auto cursor-pointer" onPointerDown={(ev) => ev.stopPropagation()} onClick={() => onSelect(sel?.kind === "buffer" && sel.key === e.bufferKey ? null : { kind: "buffer", key: e.bufferKey })}>
                    <title>{`${sc.models.find((m) => m.id === e.modelId)?.name ?? e.modelId} · ${bufferCode(sc, Number(e.bufferKey.split("|").pop()))}`}</title>
                  </path>
                </g>
              );
            })}
          </svg>

          {placed.map((n) => {
            const nodeModels = n.models.filter((id) => !hidden.has(id));
            const faded = nodeModels.length === 0 || (related !== null && !related.has(n.id));
            const common = { left: n.x, top: n.y, width: n.w, height: n.h };
            if (n.kind === "buffer") {
              const b = Number(n.ref);
              const sm = fa.supermarkets.find((s) => s.boundary === b);
              return (
                <div key={n.id} className={cn("absolute z-10 rounded-md border border-dashed bg-card/90 px-2 py-1.5 shadow-sm transition-opacity", faded && "opacity-30")} style={common} onPointerDown={(ev) => ev.stopPropagation()}>
                  <p className="flex items-baseline justify-between gap-1 text-xs">
                    <span className="font-semibold">{bufferCode(sc, b)}</span>
                    <span className="truncate text-muted-foreground">{sc.buffers[b]?.name}</span>
                  </p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums">{sm ? (sm.containers != null ? `${sm.containers} cx` : `${fmt0(sm.capacityPcs)} pcs`) : "—"}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">{sm ? (sm.containers != null ? `${fmt0(sm.capacityPcs)} pcs` : sm.open ? `${sm.open} sem cálculo` : "supermercado") : "sem dados"}</p>
                </div>
              );
            }
            const k = sc.machines.find((x) => x.id === n.ref);
            const p = fa.machines[n.ref];
            const util = p?.util ?? 0;
            const selected = selNode === n.id;
            const bad = p?.status === "inviavel" || p?.status === "dados";
            return (
              <button
                key={n.id}
                type="button"
                aria-pressed={selected}
                aria-label={`${k?.name ?? n.ref}: carga ${fmtPct(util)} das horas da linha`}
                onPointerDown={(e) => onNodeDown(e, n)}
                onPointerMove={onNodeMove}
                onPointerUp={onNodeUp}
                onPointerCancel={onNodeUp}
                onClick={() => clickNode(n)}
                style={common}
                className={cn(
                  "absolute z-10 flex cursor-pointer flex-col justify-between rounded-md border bg-card px-2 py-1.5 text-left shadow-sm transition-opacity hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                  p ? STATUS_BORDER[p.status] : "border-border",
                  selected && "border-primary ring-2 ring-primary",
                  faded && "opacity-30",
                )}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="truncate text-[13px] font-semibold" data-no-translate>
                    {k?.name ?? n.ref}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    {bad && <CircleAlert className="size-3.5 text-red-700" aria-hidden="true" />}
                    {p?.status === "extra" && <TriangleAlert className="size-3.5 text-amber-700" aria-hidden="true" />}
                    {(p?.members.length ?? 0) > 1 && <Layers className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                  </span>
                </span>
                <span className="flex items-center gap-1" aria-hidden="true">
                  {n.models.map((id) => (
                    <span key={id} className="h-1.5 w-4 rounded-full" style={{ background: style.get(id)?.color, opacity: hidden.has(id) ? 0.25 : 1 }} />
                  ))}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span className={cn("block h-full rounded-full", util > 1 ? "bg-red-600" : "bg-primary")} style={{ width: `${Math.min(100, util * 100)}%` }} />
                  </span>
                  <span className={cn("text-[11px] tabular-nums", util > 1 ? "font-semibold text-red-700" : "text-muted-foreground")}>{fmtPct(util)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="pointer-events-none absolute right-3 bottom-2 rounded bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground">Arraste o fundo para mover · Ctrl + roda do mouse para zoom · arraste um bloco para reorganizar</p>
      </div>
    </div>
  );
}
