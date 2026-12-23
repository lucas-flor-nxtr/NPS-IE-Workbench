import { useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Combine, Download, FileSpreadsheet, MapPin, Pencil, Plus, Power, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { BulkUploadDialog } from "@/pages/cadastros-bulk";
import { PlantFlowchart } from "@/pages/cadastros-flowchart";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import { isAdmin, plantLabel, useMe } from "@/lib/access";
import {
  addDictItem,
  canAddToDictionary,
  canManageDictionary,
  deleteDictItem,
  DICT_KINDS,
  VISIBLE_KINDS,
  fetchUsage,
  renameInStudies,
  sameName,
  updateDictItem,
  useDictionary,
  usageKey,
  dictKey,
  type DictItem,
  type DictKind,
} from "@/lib/dictionary";
import { importFromStudies } from "@/lib/dictionary-sync";
import { isDemoName } from "@/lib/demo-name";
import { INDEX_QUERY_PREFIX, SCENARIO_QUERY_PREFIX } from "@/lib/scenario-store";

type Draft = { id?: number; kind: DictKind; name: string; parent: string; oee: string; changeover: string; original?: string };
const PARENT_OF: Partial<Record<DictKind, DictKind>> = { maquina: "celula" };
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

export function CadastrosPage() {
  const plant = useOutletContext<{ plant: string } | undefined>()?.plant ?? "";
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const dict = useDictionary(plant);
  const usage = useQuery({ queryKey: usageKey(plant), queryFn: () => fetchUsage(plant), enabled: !!plant, staleTime: 60_000 });
  const [kind, setKind] = useState<DictKind>("celula");
  const [view, setView] = useState<"list" | "flow">("list");
  const [term, setTerm] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [merge, setMerge] = useState<{ from: DictItem; into: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulk, setBulk] = useState(false);
  const manage = canManageDictionary(me.data, plant);
  const add = canAddToDictionary(me.data, plant);
  const by = me.data?.name || me.data?.email || "";
  const kindInfo = DICT_KINDS.find((k) => k.id === kind)!;
  const parentKind = PARENT_OF[kind];

  const items = useMemo(
    () => (dict.data ?? []).filter((i) => i.kind === kind && (!term.trim() || i.name.toLowerCase().includes(term.trim().toLowerCase()))),
    [dict.data, kind, term],
  );
  const parents = (dict.data ?? []).filter((i) => i.kind === parentKind && i.active);
  const count = (k: DictKind) => (dict.data ?? []).filter((i) => i.kind === k).length;
  const used = (i: DictItem) => usage.data?.(i.kind, i.name).studies ?? [];
  const childrenOf = (i: DictItem) => (dict.data ?? []).filter((c) => PARENT_OF[c.kind] === i.kind && sameName(c.parent, i.name));

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: dictKey(plant) });
    void qc.invalidateQueries({ queryKey: usageKey(plant) });
    void qc.invalidateQueries({ queryKey: INDEX_QUERY_PREFIX });
    void qc.invalidateQueries({ queryKey: SCENARIO_QUERY_PREFIX });
  };

  const save = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return void toast.error("Enter a name.");
    if (isDemoName(name)) return void toast.error("Names starting with DEMO are reserved for demonstration data and are not stored in Master data.");
    const clash = (dict.data ?? []).find((i) => i.kind === draft.kind && i.id !== draft.id && sameName(i.name, name));
    if (clash) return void toast.error(`"${clash.name}" already exists. Use Merge to combine duplicates.`);
    setBusy(true);
    try {
      const values = { parent: draft.parent, oee: draft.kind === "maquina" ? (num(draft.oee) != null ? num(draft.oee)! / 100 : null) : null, changeoverMin: draft.kind === "maquina" ? num(draft.changeover) : null };
      if (draft.id) {
        const renamed = draft.original != null && draft.original !== name;
        if (renamed) await renameInStudies(plant, draft.kind, draft.original!, name);
        if (renamed) for (const c of (dict.data ?? []).filter((c) => PARENT_OF[c.kind] === draft.kind && sameName(c.parent, draft.original!))) await updateDictItem(c.id, { parent: name });
        await updateDictItem(draft.id, { name, ...values });
      } else {
        await addDictItem(plant, { kind: draft.kind, name, ...values }, by);
      }
      toast.success("Saved.");
      setDraft(null);
      refresh();
    } catch {
      toast.error("Could not save in SharePoint. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const doMerge = async () => {
    if (!merge) return;
    const target = (dict.data ?? []).find((i) => String(i.id) === merge.into);
    if (!target) return void toast.error("Choose the item to keep.");
    setBusy(true);
    try {
      const n = await renameInStudies(plant, merge.from.kind, merge.from.name, target.name);
      for (const c of childrenOf(merge.from)) await updateDictItem(c.id, { parent: target.name });
      await deleteDictItem(merge.from.id);
      toast.success(`Merged into ${target.name}${n ? ` (${n} study entries updated)` : ""}.`);
      setMerge(null);
      refresh();
    } catch {
      toast.error("Could not merge in SharePoint. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (i: DictItem) => {
    const ok = await confirm({ title: `Delete ${i.name}?`, description: "It is not used by any study.", confirmLabel: "Delete", destructive: true });
    if (!ok) return;
    try {
      await deleteDictItem(i.id);
      toast.success("Deleted.");
      refresh();
    } catch {
      toast.error("Could not delete in SharePoint. Try again.");
    }
  };
  const toggle = async (i: DictItem) => {
    try {
      await updateDictItem(i.id, { active: !i.active });
      refresh();
    } catch {
      toast.error("Could not save in SharePoint. Try again.");
    }
  };

  const pullFromStudies = async () => {
    setBusy(true);
    try {
      const n = await importFromStudies(plant, by);
      toast.success(n ? `${n} item(s) added from the saved studies.` : "Nothing new: Master data already has everything the studies use.");
      refresh();
    } catch {
      toast.error("Could not read or save in SharePoint. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const blank = (): Draft => ({ kind, name: "", parent: "", oee: "85", changeover: "0" });
  const cols = kind === "maquina" ? 7 : parentKind ? 5 : 4;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-6 lg:px-6" id="conteudo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Master data</h1>
          <p className="text-sm text-muted-foreground">
            {`Plant ${plantLabel(plant)}. Shared by WIP Buffer and Yamazumi. `}
            {manage ? "You can add, correct, merge and deactivate items." : add ? "You can add items; the plant lead corrects and merges them." : "Read only."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin(me.data) && (
            <Button variant="outline" asChild>
              <Link to="/cadastros/plantas">
                <MapPin aria-hidden="true" /> Divisions and plants
              </Link>
            </Button>
          )}
          {isAdmin(me.data) && (
            <Button variant="outline" disabled={busy} onClick={() => setBulk(true)} title="Add many cells, families and machines at once from an Excel file">
              <FileSpreadsheet aria-hidden="true" /> Bulk upload
            </Button>
          )}
          {add && (
            <Button variant="outline" disabled={busy} onClick={() => void pullFromStudies()} title="Add to Master data the cells, families and machines that saved studies and scenarios already use">
              <Download aria-hidden="true" /> Import from studies
            </Button>
          )}
          {add && (
            <Button onClick={() => setDraft(blank())}>
              <Plus aria-hidden="true" /> {`Add ${kindInfo.label.toLowerCase()}`}
            </Button>
          )}
        </div>
      </div>

      <ToggleGroup type="single" size="sm" variant="outline" value={view} onValueChange={(v) => v && setView(v as "list" | "flow")} aria-label="Master data view" className="w-fit">
        <ToggleGroupItem value="list">List</ToggleGroupItem>
        <ToggleGroupItem value="flow">Flowchart</ToggleGroupItem>
      </ToggleGroup>

      {view === "list" && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={kind} onValueChange={(v) => setKind(v as DictKind)}>
          <TabsList>
            {VISIBLE_KINDS.map((k) => (
              <TabsTrigger key={k.id} value={k.id}>
                {k.plural}
                <span className="ml-1.5 rounded-full bg-background/70 px-1.5 text-xs tabular-nums text-muted-foreground">{count(k.id)}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <label className="relative">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search" className="w-56 pl-8" />
        </label>
      </div>
      )}

      {view === "flow" ? (
        dict.isLoading ? <LoadingState /> : <PlantFlowchart key={plant} plant={plant} dict={dict.data ?? []} canCreate={add} />
      ) : dict.isLoading ? (
        <LoadingState />
      ) : dict.error ? (
        <ConnectorErrorState error={dict.error} connector="SharePoint" className="rounded-lg border py-6" />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Name</TableHead>
                {parentKind && <TableHead scope="col">Cell</TableHead>}
                {kind === "maquina" && <TableHead scope="col" className="text-right">OEE</TableHead>}
                {kind === "maquina" && <TableHead scope="col" className="text-right">Changeover (min)</TableHead>}
                <TableHead scope="col">Used in</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={cols} className="py-8 text-center text-sm text-muted-foreground">
                    {term ? "Nothing matches the search." : `No ${kindInfo.plural.toLowerCase()} yet in this plant.`}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((i) => {
                  const u = used(i);
                  return (
                    <TableRow key={i.id} className={i.active ? undefined : "text-muted-foreground"}>
                      <TableHead scope="row" className="font-medium" data-no-translate>
                        {i.name}
                        {i.createdBy && <span className="block text-xs font-normal text-muted-foreground">{i.createdBy}</span>}
                      </TableHead>
                      {parentKind && <TableCell data-no-translate>{i.parent || "—"}</TableCell>}
                      {kind === "maquina" && <TableCell className="text-right tabular-nums">{i.oee != null ? `${Math.round(i.oee * 100)}%` : "—"}</TableCell>}
                      {kind === "maquina" && <TableCell className="text-right tabular-nums">{i.changeoverMin ?? "—"}</TableCell>}
                      <TableCell className="text-sm">
                        {usage.isLoading ? (
                          "…"
                        ) : u.length ? (
                          <span title={u.map((s) => s.name).join(", ")} data-no-translate-en>
                            {`${u.length} stud${u.length > 1 ? "ies" : "y"}`}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Not used</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={i.active ? "outline" : "secondary"}>{i.active ? "Active" : "Inactive"}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {manage && (
                          <span className="inline-flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit ${i.name}`}
                              onClick={() =>
                                setDraft({ id: i.id, kind: i.kind, name: i.name, original: i.name, parent: i.parent, oee: i.oee != null ? String(Math.round(i.oee * 100)) : "", changeover: i.changeoverMin != null ? String(i.changeoverMin) : "" })
                              }
                            >
                              <Pencil aria-hidden="true" />
                            </Button>
                            <Button variant="ghost" size="sm" aria-label={`Merge ${i.name} into another item`} onClick={() => setMerge({ from: i, into: "" })}>
                              <Combine aria-hidden="true" />
                            </Button>
                            <Button variant="ghost" size="sm" aria-label={i.active ? `Deactivate ${i.name}` : `Activate ${i.name}`} onClick={() => void toggle(i)}>
                              <Power aria-hidden="true" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete ${i.name}`}
                              disabled={u.length > 0 || usage.isLoading}
                              title={u.length > 0 ? "In use: deactivate instead" : undefined}
                              onClick={() => void remove(i)}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {bulk && <BulkUploadDialog plant={plant} items={dict.data ?? []} by={by} onClose={() => setBulk(false)} onDone={refresh} />}

      <Dialog open={!!draft} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? `Edit ${kindInfo.label.toLowerCase()}` : `Add ${kindInfo.label.toLowerCase()}`}</DialogTitle>
            <DialogDescription>
              {draft?.id ? "Renaming also updates every study of this plant that uses this name." : `Plant ${plantLabel(plant)}.`}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="dic-nome">Name</Label>
                <Input id="dic-nome" value={draft.name} maxLength={120} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              {parentKind && (
                <div className="space-y-1.5">
                  <Label htmlFor="dic-pai">Cell (optional)</Label>
                  <NativeSelect id="dic-pai" value={draft.parent} onChange={(e) => setDraft({ ...draft, parent: e.target.value })} className="w-full">
                    <NativeSelectOption value="">—</NativeSelectOption>
                    {parents.map((p) => (
                      <NativeSelectOption key={p.id} value={p.name}>
                        {p.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}
              {kind === "maquina" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="dic-oee">OEE (%)</Label>
                    <Input id="dic-oee" inputMode="decimal" value={draft.oee} onChange={(e) => setDraft({ ...draft, oee: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dic-co">Default changeover (min)</Label>
                    <Input id="dic-co" inputMode="decimal" value={draft.changeover} onChange={(e) => setDraft({ ...draft, changeover: e.target.value })} />
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!merge} onOpenChange={(o) => !o && !busy && setMerge(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Merge ${merge?.from.name ?? ""}`}</DialogTitle>
            <DialogDescription>Choose the item to keep. Every study of this plant that uses the duplicate is updated, and the duplicate is deleted.</DialogDescription>
          </DialogHeader>
          {merge && (
            <div className="space-y-1.5">
              <Label htmlFor="dic-merge">Keep</Label>
              <NativeSelect id="dic-merge" value={merge.into} onChange={(e) => setMerge({ ...merge, into: e.target.value })} className="w-full">
                <NativeSelectOption value="">Choose…</NativeSelectOption>
                {(dict.data ?? [])
                  .filter((i) => i.kind === merge.from.kind && i.id !== merge.from.id)
                  .map((i) => (
                    <NativeSelectOption key={i.id} value={String(i.id)}>
                      {i.name}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setMerge(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !merge?.into} onClick={() => void doMerge()}>
              {busy ? "Merging…" : "Merge"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
