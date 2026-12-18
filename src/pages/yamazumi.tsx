import { useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChartColumnStacked, FlaskConical, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { canEdit, isAdmin, plantLabel, useMe } from "@/lib/access";
import { useConfirm } from "@/hooks/use-confirm";
import { generateDemo, isDemo, removeDemo } from "@/lib/yamazumi-demo";
import { dictKey } from "@/lib/dictionary";
import { NamePicker } from "@/components/name-picker";
import { canAddToDictionary, ensureInDictionary, sameName, useDictionary, useRefreshDictionary } from "@/lib/dictionary";
import { emptyData, uid } from "@/lib/yamazumi-domain";
import { newYKey, saveYScenario, useYScenarios, yListKey, type YScenario } from "@/lib/yamazumi-store";
import { fmtPct, fmtS, Y_STATUS } from "@/lib/yamazumi-format";

export function YamazumiPage() {
  const plant = useOutletContext<{ plant: string } | undefined>()?.plant ?? "";
  const me = useMe();
  const list = useYScenarios(plant);
  const dict = useDictionary(plant);
  const [creating, setCreating] = useState(false);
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
    const ok = await confirm({ title: "Remove demo data?", description: "Deletes only scenarios, lines, cells and models whose name starts with DEMO. Real data is not touched.", confirmLabel: "Remove", destructive: true });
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

  // Agrupa por linha > célula (a linha vem do dicionário da célula).
  const groups = useMemo(() => {
    const lineOf = (cell: string) => (dict.data ?? []).find((i) => i.kind === "celula" && sameName(i.name, cell))?.parent || "";
    const map = new Map<string, Map<string, YScenario[]>>();
    for (const s of list.data ?? []) {
      const line = lineOf(s.cell) || s.line || "No line";
      const cells = map.get(line) ?? new Map<string, YScenario[]>();
      const arr = cells.get(s.cell || "No cell") ?? [];
      arr.push(s);
      cells.set(s.cell || "No cell", arr);
      map.set(line, cells);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [list.data, dict.data]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 lg:px-6" id="conteudo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ChartColumnStacked className="size-5 text-primary" aria-hidden="true" /> Yamazumi
          </h1>
          <p className="text-sm text-muted-foreground">{`Plant ${plantLabel(plant)} · operator balance per cell`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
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
      ) : !groups.length ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          No Yamazumi scenarios in this plant yet.{editor ? " Create the first one with “New scenario”." : ""}
        </div>
      ) : (
        groups.map(([line, cells]) => (
          <section key={line} className="space-y-3">
            <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase" data-no-translate>
              {line}
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              {[...cells.entries()].map(([cell, scs]) => (
                <div key={cell} className="rounded-xl border border-t-4 border-t-primary bg-card p-4 shadow-sm">
                  <h3 className="mb-3 font-semibold" data-no-translate>
                    {cell}
                  </h3>
                  <ul className="divide-y">
                    {scs
                      .sort((a, b) => a.name.localeCompare(b.name) || b.revision - a.revision)
                      .map((s) => (
                        <li key={s.key}>
                          <Link to={`/yamazumi/${s.key}`} className="flex items-center gap-3 rounded-md px-1 py-2.5 text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring">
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
                            </span>
                            <Badge variant="outline" className={Y_STATUS[s.status].cls}>
                              {Y_STATUS[s.status].label}
                            </Badge>
                          </Link>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
      {creating && <NewScenario plant={plant} onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewScenario({ plant, onClose }: { plant: string; onClose: () => void }) {
  const me = useMe();
  const dict = useDictionary(plant);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const refreshDict = useRefreshDictionary();
  const [name, setName] = useState("");
  const [cell, setCell] = useState("");
  const [desc, setDesc] = useState("");
  const [ops, setOps] = useState("3");
  const [busy, setBusy] = useState(false);
  const by = me.data?.name || me.data?.email || "";
  const cells = (dict.data ?? []).filter((i) => i.kind === "celula" && i.active);
  const create = async () => {
    if (!name.trim()) return void toast.error("Enter a scenario name.");
    if (!cell.trim()) return void toast.error("Choose or type a cell.");
    const n = Math.max(1, Math.min(30, Math.round(Number(ops) || 1)));
    setBusy(true);
    try {
      const key = newYKey();
      const data = emptyData();
      data.operators = Array.from({ length: n }, (_, i) => ({ id: uid(), label: `Op ${i + 1}` }));
      const line = cells.find((c) => sameName(c.name, cell))?.parent ?? "";
      await saveYScenario(
        { key, plant, line, cell: cell.trim(), name, description: desc, status: "rascunho", revision: 1, lineage: key, targetCt: null, data, ctSeconds: null, efficiency: null, modifiedBy: by, modified: "" },
        by,
      );
      if (canAddToDictionary(me.data, plant)) {
        const added = await ensureInDictionary(plant, [{ kind: "celula", name: cell }], by);
        if (added) toast.info(`Cell ${cell.trim()} added to Master data.`);
        void refreshDict(plant);
      }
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
          <DialogTitle>New Yamazumi scenario</DialogTitle>
          <DialogDescription>{`Plant ${plantLabel(plant)}. Models and work elements are added in the scenario.`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="y-nome">Scenario name</Label>
            <Input id="y-nome" value={name} maxLength={120} autoFocus placeholder="e.g. 5 operators" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-[1fr_8rem] gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="y-celula">Cell</Label>
              <NamePicker id="y-celula" value={cell} options={cells.map((c) => c.name)} otherLabel="Other (type a new cell)…" placeholder="Type the cell name" onChange={setCell} />
              {cells.length === 0 && <p className="text-xs text-muted-foreground">No cells in Master data yet. Type a new one, or use Import from studies in Master data.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="y-ops">Operators</Label>
              <Input id="y-ops" type="number" min={1} max={30} value={ops} onChange={(e) => setOps(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="y-desc">Description (optional)</Label>
            <Textarea id="y-desc" rows={2} maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void create()}>
            {busy ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
