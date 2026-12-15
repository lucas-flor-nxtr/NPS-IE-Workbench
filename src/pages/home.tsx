import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Copy, FolderOpen, Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PagedList } from "@/components/paged-list";
import { EmptyState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import { fmt0, fmtH, plural } from "@/lib/buffer-engine";
import { asStatus, canEdit, plantLabel, STATUS_LABEL, useMe } from "@/lib/access";

const useActivePlant = () => useOutletContext<{ plant: string } | undefined>()?.plant ?? "";
const STATUS_STYLE = {
  rascunho: "border-neutral-300 bg-neutral-50 text-neutral-700",
  revisao: "border-amber-500/40 bg-amber-50 text-amber-900",
  aprovado: "border-emerald-600/40 bg-emerald-50 text-emerald-800",
} as const;
import {
  DRAFT_ROUTE_KEY,
  deleteDimensionamento,
  fetchIndexPage,
  headerFromRow,
  INDEX_PAGE_SIZE,
  INDEX_QUERY_PREFIX,
  newScenarioKey,
  SCENARIO_QUERY_PREFIX,
  type DraftOrigin,
  type DraftState,
  type FlowSummary,
  type HeaderInfo,
  type SpRow,
} from "@/lib/scenario-store";

type Seed = { name: string; planta: string; celula: string; descricao: string; origin: DraftOrigin };

const dateFmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

function FlowStrip({ flow }: { flow: FlowSummary | null }) {
  if (!flow || flow.stages.length === 0)
    return <p className="rounded-lg bg-muted/60 px-3 py-4 text-sm text-muted-foreground">Sem etapas cadastradas</p>;
  const max = Math.max(1, ...flow.buffers.map((b) => b.pcs));
  return (
    <ol
      aria-label="Etapas do fluxo e buffers entre elas"
      className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-lg bg-muted/60 p-3"
    >
      {flow.stages.map((stage, i) => {
        const b = i > 0 ? flow.buffers[i - 1] : undefined;
        return (
          <Fragment key={i}>
            {b && (
              <li className="flex min-w-14 flex-col items-center gap-1 px-1">
                <span className="text-[11px] leading-none font-semibold whitespace-nowrap tabular-nums">
                  {b.code || "—"} · {fmt0(b.pcs)}
                  <span className="sr-only"> peças</span>
                </span>
                <span
                  aria-hidden="true"
                  className="h-1.5 rounded-full bg-primary forced-colors:bg-[CanvasText]"
                  style={{ width: `${10 + Math.round((46 * b.pcs) / max)}px` }}
                />
                {b.open > 0 && (
                  <span className="text-[10px] leading-none font-medium text-red-700 dark:text-red-300">
                    {plural(b.open, "indefinido", "indefinidos")}
                  </span>
                )}
              </li>
            )}
            <li className="max-w-36 truncate rounded-md border bg-background px-2 py-1 text-xs font-medium">{stage}</li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function Fact({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm font-semibold tabular-nums">{children}</dd>
      {sub ? <dd className="truncate text-xs text-muted-foreground tabular-nums">{sub}</dd> : null}
    </div>
  );
}

function ScenarioCard({
  h,
  busy,
  progress,
  onDuplicate,
  onDelete,
}: {
  h: HeaderInfo;
  busy: boolean;
  progress: { done: number; total: number } | null;
  onDuplicate: (h: HeaderInfo) => void;
  onDelete: (h: HeaderInfo) => void;
}) {
  const me = useMe();
  const editable = canEdit(me.data, h.meta.planta);
  const s = h.summary;
  const where = h.meta.celula;
  const st = asStatus(h.meta.status);
  const titleId = `dim-${h.id}`;
  const updated = h.modified ? dateFmt.format(new Date(h.modified)) : null;
  return (
    <li aria-labelledby={titleId} className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={titleId} className="truncate text-base font-semibold">
            <Link
              to={`/dimensionamentos/${h.key}`}
              className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {h.settings.name}
            </Link>
          </h3>
          <p className="truncate text-sm text-muted-foreground">{where || "Célula não informada"}</p>
          <Badge variant="outline" className={`mt-1 ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</Badge>
        </div>
        {s.highAlerts != null && s.highAlerts > 0 && (
          <Badge
            variant="outline"
            className="shrink-0 border-red-600/30 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
          >
            <TriangleAlert aria-hidden="true" />
            {plural(s.highAlerts, "alerta alto", "alertas altos")}
          </Badge>
        )}
      </div>

      <FlowStrip flow={s.flow} />

      <dl className="grid grid-cols-2 gap-3 border-t pt-3">
        <Fact label="Supermercado total" sub={s.totalPcs != null ? `${fmt0(s.totalPcs)} pcs` : undefined}>
          {s.containers != null && s.containers > 0 ? plural(s.containers, "caixa", "caixas") : s.totalPcs != null ? `${fmt0(s.totalPcs)} pcs` : "—"}
        </Fact>
        <Fact label="Troca de modelo" sub={s.bottleneck ? `definido por ${s.bottleneck}` : undefined}>
          {s.cycleH != null ? `a cada ${fmtH(s.cycleH)}` : "sem troca"}
        </Fact>
      </dl>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {s.models != null && s.machines != null
            ? `${plural(s.models, "modelo ativo", "modelos ativos")} · ${plural(s.machines, "máquina", "máquinas")}`
            : null}
          {updated && (
            <span className="block">
              Salvo em {updated}
              {h.editor ? ` por ${h.editor}` : ""}
            </span>
          )}
        </p>
        <div className="flex flex-wrap gap-1">
          <Button asChild variant="outline" size="sm">
            <Link to={`/dimensionamentos/${h.key}`} aria-label={`Abrir ${h.settings.name}`}>
              <FolderOpen aria-hidden="true" /> Abrir
            </Link>
          </Button>
          {editable && (<>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDuplicate(h)}
            disabled={busy}
            aria-label={`Duplicar ${h.settings.name}`}
          >
            <Copy aria-hidden="true" /> Duplicar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDelete(h)}
            disabled={busy}
            aria-label={`Excluir ${h.settings.name}`}
            className="text-red-700 hover:text-red-800 dark:text-red-300"
          >
            <Trash2 aria-hidden="true" /> Excluir
          </Button>
          </>)}
        </div>
      </div>
      {progress && (
        <p role="status" className="text-xs font-medium text-muted-foreground">
          Excluindo do SharePoint… {progress.done}/{progress.total}
        </p>
      )}
    </li>
  );
}

function ScenarioGrid({
  rows,
  deleting,
  onDuplicate,
  onDelete,
}: {
  rows: SpRow[];
  deleting: { key: string; done: number; total: number } | null;
  onDuplicate: (h: HeaderInfo) => void;
  onDelete: (h: HeaderInfo) => void;
}) {
  const plant = useActivePlant();
  const items = rows
    .map(headerFromRow)
    .filter((h): h is HeaderInfo => h !== null)
    .filter((h) => h.meta.planta.trim() === plant);
  items.sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? "") || b.id - a.id);
  const skipped = rows.map(headerFromRow).filter((h) => h === null).length;
  return (
    <div className="space-y-3">
      {items.length === 0 && (
        <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">{`Nenhum dimensionamento na planta ${plantLabel(plant)}.`}</p>
      )}
      <ul aria-label="Dimensionamentos salvos" className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {items.map((h) => (
          <ScenarioCard
            key={h.id}
            h={h}
            busy={deleting !== null}
            progress={deleting?.key === h.key ? deleting : null}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        ))}
      </ul>
      {skipped > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CircleAlert className="size-3.5" aria-hidden="true" />
          {plural(skipped, "linha da lista sem chave válida não aparece aqui", "linhas da lista sem chave válida não aparecem aqui")}.
        </p>
      )}
    </div>
  );
}

function NewForm({ seed, onCreate, onCancel }: { seed: Seed; onCreate: (d: DraftState) => void; onCancel: () => void }) {
  const copy = seed.origin.kind === "copia" ? seed.origin : null;
  const active = useActivePlant();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const name = get("nome");
    if (!name) return;
    // A planta é a ativa no menu. As células e linhas envolvidas são escolhidas dentro do estudo
    // (numa cópia, vêm do estudo de origem).
    onCreate({
      key: newScenarioKey(),
      name,
      meta: { planta: active, celula: copy ? seed.celula : "", descricao: get("descricao"), anotacoes: "" },
      origin: copy ?? { kind: "vazio" },
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{copy ? "Duplicar dimensionamento" : "Novo dimensionamento"}</DialogTitle>
        {copy && <DialogDescription>Cópia de {copy.name}</DialogDescription>}
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor="novo-nome">Nome</Label>
        <Input id="novo-nome" name="nome" required maxLength={120} defaultValue={seed.name} autoFocus />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="novo-descricao">Descrição</Label>
        <Textarea id="novo-descricao" name="descricao" rows={2} maxLength={2000} defaultValue={seed.descricao} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit">{copy ? "Duplicar" : "Criar"}</Button>
      </DialogFooter>
    </form>
  );
}

const blankSeed = (): Seed => ({ name: "", planta: "", celula: "", descricao: "", origin: { kind: "vazio" } });

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [seed, setSeed] = useState<Seed | null>(null);
  const [seedVersion, setSeedVersion] = useState(0);
  const [deleting, setDeleting] = useState<{ key: string; done: number; total: number } | null>(null);
  const me = useMe();
  const canCreate = canEdit(me.data, useActivePlant());

  const openDialog = (s: Seed) => {
    setSeed(s);
    setSeedVersion((v) => v + 1);
  };

  const duplicate = (h: HeaderInfo) =>
    openDialog({
      name: `Cópia de ${h.settings.name}`.slice(0, 120),
      planta: h.meta.planta,
      celula: h.meta.celula,
      descricao: h.meta.descricao,
      origin: { kind: "copia", key: h.key, name: h.settings.name },
    });

  const create = (d: DraftState) => {
    setSeed(null);
    navigate(`/dimensionamentos/${DRAFT_ROUTE_KEY}`, { state: { rascunho: d } });
  };

  const remove = async (h: HeaderInfo) => {
    const ok = await confirm({
      title: `Excluir o dimensionamento ${h.settings.name}?`,
      description: "Os dados de entrada dele também são apagados do SharePoint. O app não consegue desfazer a exclusão.",
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    setDeleting({ key: h.key, done: 0, total: 0 });
    try {
      const r = await deleteDimensionamento(h, (done, total) => setDeleting({ key: h.key, done, total }));
      if (r.headerDeleted) toast.success(`${h.settings.name} foi excluído.`);
      else if (r.remaining > 0)
        toast.error(
          `${plural(r.remaining, "registro não foi excluído", "registros não foram excluídos")}. O dimensionamento continua na lista; tente excluir de novo.`,
        );
      else toast.error("Os dados foram excluídos, mas o dimensionamento continua na lista. Tente excluir de novo.");
    } catch {
      toast.error("Não foi possível excluir no SharePoint. Tente de novo.");
    } finally {
      setDeleting(null);
      queryClient.removeQueries({ queryKey: [...SCENARIO_QUERY_PREFIX, h.key] });
      void queryClient.invalidateQueries({ queryKey: INDEX_QUERY_PREFIX });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-5 px-4 py-5 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Dimensionamentos</h1>
        {canCreate && (
          <Button onClick={() => openDialog(blankSeed())} disabled={deleting !== null}>
            <Plus aria-hidden="true" /> Novo dimensionamento
          </Button>
        )}
      </div>

      <section id="conteudo" tabIndex={-1} aria-labelledby="lista-title" className="outline-none">
        <h2 id="lista-title" className="sr-only">
          Dimensionamentos salvos no SharePoint
        </h2>
        <PagedList<SpRow, string>
          cacheKey={[...INDEX_QUERY_PREFIX, INDEX_PAGE_SIZE]}
          connectorLabel="SharePoint"
          supportsPagination
          fetchPage={fetchIndexPage}
          renderRows={(rows) => (
            <ScenarioGrid rows={rows} deleting={deleting} onDuplicate={duplicate} onDelete={(h) => void remove(h)} />
          )}
          empty={
            <div className="rounded-xl border bg-card">
              <EmptyState
                title="Nenhum dimensionamento salvo"
                action={
                  <Button onClick={() => openDialog(blankSeed())}>
                    <Plus aria-hidden="true" /> Novo dimensionamento
                  </Button>
                }
              />
            </div>
          }
        />
      </section>

      <Dialog open={seed !== null} onOpenChange={(o) => !o && setSeed(null)}>
        <DialogContent className="sm:max-w-lg" showCloseButton={false}>
          {seed && <NewForm key={seedVersion} seed={seed} onCreate={create} onCancel={() => setSeed(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
