import { useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChartColumnStacked, FileSpreadsheet, FlaskConical, Plus, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { canEdit, isAdmin, plantLabel, useMe } from "@/lib/access";
import { useConfirm } from "@/hooks/use-confirm";
import { generateDemo, isDemo, removeDemo } from "@/lib/yamazumi-demo";
import { dictKey } from "@/lib/dictionary";
import { ImportWctDialog } from "@/pages/yamazumi-wct-import";
import { NewScenario } from "@/pages/yamazumi-new";
import { PlantOverview } from "@/pages/yamazumi-overview";
import { PdfButton, PrintHeader, PrintStyles } from "@/components/print-pdf";
import { useDictionary } from "@/lib/dictionary";
import { useYScenarios, yListKey, type YScenario, type YStatus } from "@/lib/yamazumi-store";
import { fmtPct, fmtS, Y_STATUS } from "@/lib/yamazumi-format";
import { groupRevisions, lineageOf } from "@/lib/yamazumi-revisions";
import { cn } from "@/lib/utils";

export function YamazumiPage() {
  const plant = useOutletContext<{ plant: string } | undefined>()?.plant ?? "";
  const me = useMe();
  const list = useYScenarios(plant);
  const dict = useDictionary(plant);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const editor = canEdit(me.data, plant);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [demoBusy, setDemoBusy] = useState(false);
  const hasDemo = (list.data ?? []).some((s) => isDemo(s.name)) || (dict.data ?? []).some((i) => isDemo(i.name));
  const by = me.data?.name || me.data?.email || "";
  const after = () => {
    void qc.invalidateQueries({ queryKey: yListKey(plant) });
    void qc.invalidateQueries({ queryKey: dictKey(plant) });
  };
  const makeDemo = async () => {
    setDemoBusy(true);
    try {
      const n = await generateDemo(plant, by);
      toast.success(n ? `${n} demo scenarios created, marked DEMO.` : "Demo data already exists in this plant.");
      after();
    } catch {
      toast.error("Could not create the demo data in SharePoint. Try again.");
    } finally {
      setDemoBusy(false);
    }
  };
  const dropDemo = async () => {
    const ok = await confirm({ title: "Remove demo data?", description: "Deletes only scenarios, cells and families whose name starts with DEMO. Real data is not touched.", confirmLabel: "Remove", destructive: true });
    if (!ok) return;
    setDemoBusy(true);
    try {
      const n = await removeDemo(plant);
      toast.success(`${n} demo items removed.`);
      after();
    } catch {
      toast.error("Could not remove the demo data in SharePoint. Try again.");
    } finally {
      setDemoBusy(false);
    }
  };

  // Busca (nome, célula, descrição, nota) e filtro de status; a lista agrupa o que sobra.
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<YStatus | "">("");
  const [view, setView] = useState("list");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list.data ?? []).filter((s) => (!status || s.status === status) && (!q || [s.name, s.cell, s.description, s.data.note ?? ""].some((t) => t.toLowerCase().includes(q))));
  }, [list.data, query, status]);
  const filtering = !!query.trim() || !!status;

  // Agrupa por célula (a linha não é usada: o Master data tem células, famílias e máquinas).
  const groups = useMemo(() => {
    const cells = new Map<string, YScenario[]>();
    for (const s of filtered) {
      const arr = cells.get(s.cell || "No cell") ?? [];
      arr.push(s);
      cells.set(s.cell || "No cell", arr);
    }
    return [...cells.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [filtered]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 lg:px-6" id="conteudo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ChartColumnStacked className="size-5 text-primary" aria-hidden="true" /> Yamazumi
          </h1>
          <p className="text-sm text-muted-foreground">{`Plant ${plantLabel(plant)} · operator balance per cell`}</p>
        </div>
        <div className="flex flex-wrap gap-2" data-print-hide>
        {isAdmin(me.data) && (
          <Button variant="outline" disabled={demoBusy} onClick={() => void makeDemo()}>
            <FlaskConical aria-hidden="true" /> {demoBusy ? "Working…" : "Generate demo data"}
          </Button>
        )}
        {isAdmin(me.data) && hasDemo && (
          <Button variant="outline" disabled={demoBusy} onClick={() => void dropDemo()}>
            <Trash2 aria-hidden="true" /> Remove demo data
          </Button>
        )}
        {editor && (
          <Button variant="outline" onClick={() => setImporting(true)}>
            <FileSpreadsheet aria-hidden="true" /> Import WCT (Excel)
          </Button>
        )}
        {editor && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" /> New scenario
          </Button>
        )}
        </div>
      </div>

      {list.isLoading ? (
        <LoadingState />
      ) : list.error ? (
        <ConnectorErrorState error={list.error} connector="SharePoint" className="rounded-lg border py-6" />
      ) : !(list.data ?? []).length ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          No Yamazumi scenarios in this plant yet.{editor ? " Create the first one with “New scenario”." : ""}
        </div>
      ) : (
        <>
        <PrintStyles />
        <PrintHeader titleIsData={false} title={view === "overview" ? "Plant overview" : "Yamazumi scenarios"} lines={[`Plant ${plantLabel(plant)}`, status ? Y_STATUS[status].label : ""]} raw={[query.trim()]} />
        <div className="flex flex-wrap items-center justify-between gap-3" data-print-hide>
          <Tabs value={view} onValueChange={setView}>
            <TabsList>
              <TabsTrigger value="list">Scenarios</TabsTrigger>
              <TabsTrigger value="overview">Plant overview</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input aria-label="Search scenarios" placeholder="Search name, cell or note" className="w-64 pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <NativeSelect aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as YStatus | "")} className="w-40">
              <NativeSelectOption value="">All statuses</NativeSelectOption>
              {(Object.keys(Y_STATUS) as YStatus[]).map((k) => (
                <NativeSelectOption key={k} value={k}>
                  {Y_STATUS[k].label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <PdfButton size="default" />
            {filtering && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setStatus("");
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        </div>
        {view === "overview" ? (
          <PlantOverview scenarios={filtered} />
        ) : !groups.length ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No scenario matches the filters.</div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
              {groups.map(([cell, scs]) => (
                <div key={cell} className="rounded-xl border border-t-4 border-t-primary bg-card p-4 shadow-sm">
                  <h3 className="mb-3 font-semibold" data-no-translate>
                    {cell}
                  </h3>
                  <ul className="divide-y">
                    {groupRevisions(scs).map((revs) => (
                      <li key={lineageOf(revs[0])}>
                        {revs.map((s, ri) => (
                          <div key={s.key} className={ri > 0 ? "ml-4 border-l pl-2 opacity-80" : undefined}>
                          <Link to={`/yamazumi/${s.key}`} className={cn("flex items-center gap-3 rounded-md px-1 text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring", ri > 0 ? "py-1.5 text-xs" : "py-2.5")}>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium" data-no-translate>
                                {s.name}
                                <span className="ml-1.5 text-xs font-normal text-muted-foreground">{`Rev. ${s.revision}`}</span>
                              </span>
                              <span className="flex items-center gap-3 text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1">
                                  <Users className="size-3" aria-hidden="true" />
                                  {s.data.operators.length}
                                </span>
                                <span>{`CT ${fmtS(s.ctSeconds)}`}</span>
                                <span>{`Eff. ${fmtPct(s.efficiency)}`}</span>
                              </span>
                              {s.data.note && (
                                <span className="block truncate text-xs text-muted-foreground italic" data-no-translate>
                                  {s.data.note}
                                </span>
                              )}
                            </span>
                            {s.data.elements.some((e) => e.machinePending) && (
                              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                                Pending machines
                              </Badge>
                            )}
                            <Badge variant="outline" className={Y_STATUS[s.status].cls}>
                              {Y_STATUS[s.status].label}
                            </Badge>
                          </Link>
                          </div>
                        ))}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        )}
        </>
      )}
      {creating && <NewScenario plant={plant} onClose={() => setCreating(false)} />}
      {importing && <ImportWctDialog plant={plant} onClose={() => setImporting(false)} />}
    </div>
  );
}

