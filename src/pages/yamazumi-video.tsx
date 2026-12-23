import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Cog, FastForward, Film, Play, Plus, Rewind, Trash2, Wand2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, apiFetch } from "@/lib/api/api-fetch";
import { sameName } from "@/lib/dictionary";
import { useSeenNames } from "@/lib/seen-names";
import { isDemo } from "@/lib/yamazumi-demo";
import { LANG } from "@/lib/lang";
import { extractFrames, type FrameGrabber } from "@/lib/video-frames";
import type { VideoElement } from "@/lib/yamazumi-video-ai";
import { Button } from "@/components/ui/button";
import { NamePicker } from "@/components/name-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTIVITY_TYPES, VALUE_CATEGORIES, uid, type ActivityType, type Operator, type ValueCategory } from "@/lib/yamazumi-domain";
import { fmtS } from "@/lib/yamazumi-format";

const ACT_LABEL: Record<ActivityType, string> = { MANUAL: "Manual", MACHINE: "Machine", WALK: "Walk", WAIT: "Wait" };
const SPEEDS = [0.5, 1, 1.5, 2];
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Copia o quadro atual do vídeo para o buffer escondido (não é desenho) e devolve um JPEG. */
const grabFrame: FrameGrabber = (video, width, height, quality) => {
  const buffer = document.getElementById("vs-buffer");
  if (!(buffer instanceof HTMLCanvasElement)) return null;
  buffer.width = width;
  buffer.height = height;
  const ctx = buffer.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  return buffer.toDataURL("image/jpeg", quality);
};

export interface CapturedItem {
  id: string;
  name: string;
  activityType: ActivityType;
  valueCategory: ValueCategory;
  machine: string;
  seconds: number;
  /** início e fim no vídeo, em segundos (para voltar ao trecho) */
  from: number;
  to: number;
}

interface Props {
  editable: boolean;
  operators: Operator[];
  models: string[];
  /** máquinas/estações cadastradas, para a análise reaproveitar os nomes */
  stations: string[];
  /** lista de escolha do campo máquina (máquinas da célula + nomes já usados no cenário) */
  options: string[];
  /** todas as máquinas já cadastradas na planta (para avisar só o que é novo de verdade) */
  registered: string[];
  onAdd: (operatorId: string, model: string, items: CapturedItem[]) => void;
}

/**
 * Estudo de tempos com vídeo. "Analyze video" tira alguns quadros no navegador e o servidor
 * pede a um modelo de visão os elementos de um ciclo; a pessoa só revisa/edita a lista.
 * Também dá para marcar o fim de cada elemento à mão (sem enviar nada para fora).
 */
export function VideoStudy({ editable, operators, models, stations, options, registered, onAdd }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const status = useQuery({
    queryKey: ["yamazumi-video-status"],
    queryFn: () => apiFetch<{ configured: boolean }>("/api/yamazumi/video-status"),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState("");
  const [aiError, setAiError] = useState("");
  const cancelRef = useRef<AbortController | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [now, setNow] = useState(0);
  const [mark, setMark] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [name, setName] = useState("");
  const [type, setType] = useState<ActivityType>("MANUAL");
  const [cat, setCat] = useState<ValueCategory>("VA");
  const [machine, setMachine] = useState("");
  const [items, setItems] = useState<CapturedItem[]>([]);
  const [opId, setOpId] = useState(operators[0]?.id ?? "");
  const [model, setModel] = useState(models[0] ?? "");

  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src]);
  useEffect(() => () => cancelRef.current?.abort(), []);
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, src]);

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setSrc(URL.createObjectURL(f));
    setFileName(f.name);
    setMark(0);
    setNow(0);
    setItems([]);
  };
  const analyze = async () => {
    if (!src || busy) return;
    const ctl = new AbortController();
    cancelRef.current = ctl;
    setAiError("");
    try {
      setBusy("Reading video frames…");
      const { frames, duration } = await extractFrames(src, grabFrame, {
        signal: ctl.signal,
        onProgress: (d, n) => setBusy(`Reading video frames… ${d}/${n}`),
      });
      setBusy("Analyzing the video… this can take a minute.");
      const res = await apiFetch<{ elements: VideoElement[] }>("/api/yamazumi/video-analyze", {
        method: "POST",
        body: { frames, duration, language: LANG, hint, stations: stations.slice(0, 40) },
      });
      setItems(res.elements.map((e) => ({ id: uid(), name: e.name, activityType: e.activityType, valueCategory: e.valueCategory, machine: e.machine, seconds: round1(e.to - e.from), from: e.from, to: e.to })));
      toast.success(`${res.elements.length} element(s) found. Review them, then add to the scenario.`);
    } catch (e) {
      setAiError(
        e instanceof ApiError && e.status === 501
          ? "Automatic analysis is not set up on the server yet. Ask IT to set it up, or mark the elements by hand below."
          : (e as Error).message || "The analysis failed. Try again.",
      );
    } finally {
      setBusy("");
      cancelRef.current = null;
    }
  };
  const seek = (t: number) => {
    const v = videoRef.current;
    if (v) v.currentTime = Math.max(0, Math.min(v.duration || t, t));
  };
  const endElement = (e: FormEvent) => {
    e.preventDefault();
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    if (t <= mark + 0.05) return void toast.error("Move the video forward before ending the element.");
    setItems((l) => [...l, { id: uid(), name: name.trim() || `Element ${l.length + 1}`, activityType: type, valueCategory: cat, machine: machine.trim(), seconds: round1(t - mark), from: mark, to: t }]);
    setMark(t);
    setName("");
    nameRef.current?.focus();
  };
  // Tempo do operador e tempo de máquina são linhas separadas: cria a linha da máquina logo depois (tempo a preencher).
  const addMachineTime = (index: number) => {
    const src = items[index];
    if (!src) return;
    const row: CapturedItem = { id: uid(), name: src.machine ? `${src.machine} automatic cycle` : "Machine automatic cycle", activityType: "MACHINE", valueCategory: "VA", machine: src.machine, seconds: 0, from: src.to, to: src.to };
    setItems((l) => [...l.slice(0, index + 1), row, ...l.slice(index + 1)]);
  };
  const patch = (id: string, p: Partial<CapturedItem>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const seenNames = useSeenNames(items.map((x) => x.machine).concat(machine));
  const pickOptions = [...options];
  for (const n of [...items.map((x) => x.machine.trim()), ...seenNames]) if (n && !pickOptions.some((o) => sameName(o, n))) pickOptions.push(n);
  const newStations: string[] = [];
  for (const it of items) {
    const n = it.machine.trim();
    if (n && !isDemo(n) && !registered.some((s) => sameName(s, n)) && !newStations.some((s) => sameName(s, n))) newStations.push(n);
  }
  const total = items.reduce((s, x) => s + (x.activityType === "MACHINE" ? 0 : x.seconds), 0);

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm" aria-label="Video time study">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Video time study</h2>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent">
          <Film className="size-4" aria-hidden="true" /> Choose video
          <input type="file" accept="video/*" className="sr-only" onChange={pick} />
        </label>
      </div>
      <canvas id="vs-buffer" data-aether-canvas-purpose="non-drawing" className="hidden" aria-hidden="true" />
      <p className="text-xs text-muted-foreground">Choose the video and click Analyze video: the app creates the work elements of one cycle by itself, and you edit what is needed. The video file stays on this computer; only small still frames are sent to the company analysis service while it runs, and nothing is stored.</p>

      {!src ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">Choose a video file to start.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <video ref={videoRef} src={src} controls playsInline className="max-h-[60vh] w-full rounded-lg bg-black" onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onSeeked={(e) => setNow(e.currentTarget.currentTime)} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Button type="button" variant="outline" size="sm" aria-label="Back 1 second" onClick={() => seek((videoRef.current?.currentTime ?? 0) - 1)}>
                <Rewind aria-hidden="true" /> 1 s
              </Button>
              <Button type="button" variant="outline" size="sm" aria-label="Forward 1 second" onClick={() => seek((videoRef.current?.currentTime ?? 0) + 1)}>
                1 s <FastForward aria-hidden="true" />
              </Button>
              <NativeSelect aria-label="Playback speed" value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value))} className="w-24">
                {SPEEDS.map((s) => (
                  <NativeSelectOption key={s} value={String(s)}>{`${s}x`}</NativeSelectOption>
                ))}
              </NativeSelect>
              <span className="ml-auto tabular-nums text-muted-foreground" data-no-translate>
                {fileName}
              </span>
            </div>
          </div>

          <div className="space-y-3">
          <form
            className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void analyze();
            }}
          >
            <p className="text-sm font-medium">Automatic analysis</p>
            <div className="space-y-1">
              <Label htmlFor="vs-hint" className="text-xs">Note for the analysis (optional)</Label>
              <Input id="vs-hint" value={hint} maxLength={500} autoComplete="off" placeholder="e.g. follow the operator on the left; one part per cycle" onChange={(e) => setHint(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={!!busy || status.data?.configured === false || status.isError}>
                <Wand2 aria-hidden="true" /> Analyze video
              </Button>
              {busy && (
                <Button type="button" variant="ghost" size="sm" onClick={() => cancelRef.current?.abort()}>
                  Cancel
                </Button>
              )}
              {busy && <span className="text-xs text-muted-foreground" role="status">{busy}</span>}
            </div>
            {!busy && (status.data?.configured === false || status.isError) && (
              <p className="text-xs text-muted-foreground">Automatic analysis is not set up on the server yet. Ask IT to set it up, or mark the elements by hand below.</p>
            )}
            {aiError && <p className="text-xs text-destructive" role="alert">{aiError}</p>}
          </form>
          <details className="rounded-lg border p-3" open={status.data?.configured === false || status.isError}>
          <summary className="cursor-pointer text-sm font-medium">Mark elements by hand</summary>
          <form onSubmit={endElement} className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>
                <span className="text-muted-foreground">Element started at</span> <span className="font-semibold tabular-nums">{fmtS(mark)}</span>
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setMark(videoRef.current?.currentTime ?? 0)}>
                Start timing here
              </Button>
            </div>
            <div className="space-y-1">
              <Label htmlFor="vs-name" className="text-xs">Work element</Label>
              <Input id="vs-name" ref={nameRef} value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="space-y-1">
                <Label htmlFor="vs-type" className="text-xs">Type</Label>
                <NativeSelect id="vs-type" value={type} className="w-28" onChange={(e) => setType(e.target.value as ActivityType)}>
                  {ACTIVITY_TYPES.map((t) => (
                    <NativeSelectOption key={t} value={t}>
                      {ACT_LABEL[t]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="vs-cat" className="text-xs">Category</Label>
                <NativeSelect id="vs-cat" value={cat} className="w-24" onChange={(e) => setCat(e.target.value as ValueCategory)}>
                  {VALUE_CATEGORIES.map((c) => (
                    <NativeSelectOption key={c} value={c}>
                      {c}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="min-w-32 flex-1 space-y-1">
                <Label htmlFor="vs-machine" className="text-xs">Machine / Station</Label>
                <NamePicker id="vs-machine" value={machine} options={pickOptions} className="h-9" onChange={setMachine} />
              </div>
            </div>
            <Button type="submit" className="w-full">
              <Plus aria-hidden="true" /> {`End element at ${fmtS(now)}`}
            </Button>
          </form>
          </details>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="w-8">#</TableHead>
                  <TableHead scope="col">Work element</TableHead>
                  <TableHead scope="col">Type</TableHead>
                  <TableHead scope="col">Category</TableHead>
                  <TableHead scope="col">Machine / Station</TableHead>
                  <TableHead scope="col" className="text-right">Time (s)</TableHead>
                  <TableHead scope="col"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it, i) => (
                  <TableRow key={it.id} className={it.activityType === "MACHINE" ? "bg-emerald-50/60" : undefined}>
                    <TableCell className="tabular-nums text-muted-foreground">{i + 1}</TableCell>
                    <TableCell>
                      <Input aria-label="Element name" className="h-8 min-w-44" value={it.name} onChange={(e) => patch(it.id, { name: e.target.value })} />
                    </TableCell>
                    <TableCell>
                      <NativeSelect aria-label="Type" value={it.activityType} className="w-28" onChange={(e) => patch(it.id, { activityType: e.target.value as ActivityType })}>
                        {ACTIVITY_TYPES.map((t) => (
                          <NativeSelectOption key={t} value={t}>
                            {ACT_LABEL[t]}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <NativeSelect aria-label="Category" value={it.valueCategory} className="w-24" onChange={(e) => patch(it.id, { valueCategory: e.target.value as ValueCategory })}>
                        {VALUE_CATEGORIES.map((c) => (
                          <NativeSelectOption key={c} value={c}>
                            {c}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <NamePicker aria-label="Machine or station" className="h-8 w-40" value={it.machine} options={pickOptions} onChange={(v) => patch(it.id, { machine: v })} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        aria-label="Time (s)"
                        inputMode="decimal"
                        className="ml-auto h-8 w-20 text-right tabular-nums"
                        value={it.seconds}
                        onChange={(e) => {
                          const v = Number(e.target.value.replace(",", "."));
                          if (v >= 0) patch(it.id, { seconds: v });
                        }}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {it.activityType !== "MACHINE" && items[i + 1]?.activityType !== "MACHINE" && (
                        <Button type="button" variant="ghost" size="sm" aria-label="Add machine run time after this element" title="Add the machine run time (automatic cycle) after this element" onClick={() => addMachineTime(i)}>
                          <Cog aria-hidden="true" /> Machine time
                        </Button>
                      )}
                      <Button type="button" variant="ghost" size="sm" aria-label="Play this element in the video" title={`${fmtS(it.from)} → ${fmtS(it.to)}`} onClick={() => (seek(it.from), void videoRef.current?.play())}>
                        <Play aria-hidden="true" />
                      </Button>
                      <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${it.name}`} onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">Operator time and machine time are separate rows: the operator row (load, start) and, right after it, a Machine row for the automatic run. Use Machine time to add it and fill in the seconds; machine time does not count in the operator cycle.</p>
          {newStations.length > 0 && (
            <p className="rounded-lg border border-sky-300 bg-sky-50 p-2 text-xs text-sky-900">
              <span className="font-medium">Not in Master data yet:</span> <span data-no-translate>{newStations.join(", ")}</span>.{" "}
              <span>They are added to Master data when you save, or add them now so they show in the machine lists.</span>
            </p>
          )}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm">
              <span className="text-muted-foreground">Operator cycle (without machine time)</span> <span className="font-semibold tabular-nums">{fmtS(total)}</span>
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="vs-op" className="text-xs">Operator</Label>
                <NativeSelect id="vs-op" value={opId} className="w-28" onChange={(e) => setOpId(e.target.value)}>
                  {operators.map((o) => (
                    <NativeSelectOption key={o.id} value={o.id}>
                      {o.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="vs-model" className="text-xs">Family</Label>
                <NativeSelect id="vs-model" value={model} className="w-40" onChange={(e) => setModel(e.target.value)}>
                  {models.map((m) => (
                    <NativeSelectOption key={m} value={m}>
                      {m}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <Button
                type="button"
                disabled={!editable || !models.length || !operators.length}
                onClick={() => {
                  onAdd(opId, model || models[0], items);
                  setItems([]);
                }}
              >
                Add to scenario
              </Button>
            </div>
          </div>
          {!editable && <p className="text-xs text-muted-foreground">This scenario is read-only, so elements cannot be added.</p>}
          {editable && !models.length && <p className="text-xs text-muted-foreground">Add a family to the scenario first, so the times have somewhere to go.</p>}
        </div>
      )}
    </section>
  );
}
