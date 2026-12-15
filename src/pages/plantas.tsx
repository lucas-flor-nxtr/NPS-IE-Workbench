import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MapPin, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import { isAdmin, useMe } from "@/lib/access";
import {
  createPlant,
  deletePlant,
  fetchPlants,
  groupByDivision,
  loadDefaultPlants,
  PLANTS_KEY,
  sortDivisions,
  updatePlant,
  useCatalog,
  type PlantRec,
} from "@/lib/plants";

type Draft = { id?: number; code: string; name: string; division: string; active: boolean };

// Administração de divisões e plantas. Só Admin. Uma divisão nova nasce ao digitar um nome novo
// no campo Divisão de uma planta.
export function PlantasPage() {
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const catalog = useCatalog();
  const q = useQuery({ queryKey: PLANTS_KEY, queryFn: fetchPlants, staleTime: 5 * 60_000 });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  if (me.isLoading) return <LoadingState />;
  if (!isAdmin(me.data))
    return <p className="mx-auto max-w-3xl p-6 text-sm text-muted-foreground">Only Admins can manage divisions and plants.</p>;

  const saved: PlantRec[] = q.data ?? [];
  const usingDefaults = q.isSuccess && saved.length === 0;
  const groups = groupByDivision(catalog);
  const divisions = sortDivisions(catalog.map((x) => x.division));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: PLANTS_KEY });
  };
  const fail = () => toast.error("Could not save in SharePoint. Try again.");

  const loadDefaults = async () => {
    setBusy(true);
    try {
      await loadDefaultPlants(saved);
      toast.success("Default list saved.");
      refresh();
    } catch {
      fail();
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const code = draft.code.trim();
    const name = draft.name.trim();
    // Reaproveita a grafia de uma divisão que já existe (APAC e apac são a mesma).
    const typed = draft.division.trim();
    const division = divisions.find((d) => d.toLowerCase() === typed.toLowerCase()) ?? typed;
    if (!/^[A-Za-z0-9]{1,6}$/.test(code)) return void toast.error("The plant number must have 1 to 6 letters or digits.");
    if (!name) return void toast.error("Enter the plant name.");
    if (!division) return void toast.error("Choose or type a division.");
    if (!draft.id && catalog.some((x) => x.code.toLowerCase() === code.toLowerCase())) return void toast.error(`Plant ${code} already exists.`);
    setBusy(true);
    try {
      if (draft.id) await updatePlant(draft.id, { name, division });
      else await createPlant({ code, name, division, active: draft.active });
      toast.success("Saved.");
      setDraft(null);
      refresh();
    } catch {
      fail();
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (x: PlantRec) => {
    if (x.id == null) return;
    try {
      await updatePlant(x.id, { active: !x.active });
      refresh();
    } catch {
      fail();
    }
  };

  const remove = async (x: PlantRec) => {
    if (x.id == null) return;
    const ok = await confirm({
      title: `Delete plant ${x.code}/${x.name}?`,
      description: "Only the plant is removed from the list. Its studies, scenarios and master data stay stored. To hide a plant without deleting, deactivate it.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deletePlant(x.id);
      toast.success("Deleted.");
      refresh();
    } catch {
      toast.error("Could not delete in SharePoint. Try again.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 lg:px-6" id="conteudo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/cadastros" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden="true" /> Master data
          </Link>
          <h1 className="text-xl font-semibold">Divisions and plants</h1>
          <p className="text-sm text-muted-foreground">
            {`${catalog.length} plants in ${groups.length} divisions. Only Admins can change this list. A new division is created by typing its name in a plant.`}
          </p>
        </div>
        {q.isSuccess && !usingDefaults && (
          <Button onClick={() => setDraft({ code: "", name: "", division: divisions[0] ?? "", active: true })}>
            <Plus aria-hidden="true" /> Add plant
          </Button>
        )}
      </div>

      {q.isLoading && <LoadingState />}
      {q.error && <ConnectorErrorState error={q.error} connector="SharePoint" className="rounded-lg border py-6" />}
      {q.error && (
        <p className="text-sm text-muted-foreground">
          The list "Plantas" is not available in the app's SharePoint site, so the built-in list below is in use and cannot be edited. See the handoff note for the columns to create.
        </p>
      )}

      {usingDefaults && (
        <div className="space-y-2 rounded-xl border border-primary/40 bg-card p-4 text-sm">
          <p>The list "Plantas" in SharePoint is empty, so the app uses the built-in list below. Save it once to start editing.</p>
          <Button onClick={() => void loadDefaults()} disabled={busy}>
            {busy ? "Saving…" : "Load the default list"}
          </Button>
        </div>
      )}

      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.division} aria-label={g.division} className="overflow-hidden rounded-xl border bg-card">
            <h2 className="flex items-center justify-between border-b bg-muted/40 px-4 py-2 text-sm font-semibold">
              {g.division}
              <span className="text-xs font-normal text-muted-foreground">{`${g.plants.length} ${g.plants.length === 1 ? "plant" : "plants"}`}</span>
            </h2>
            <ul>
              {g.plants.map((x) => (
                <li key={x.code} className="flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0">
                  <MapPin className={x.active ? "size-4 text-primary" : "size-4 text-muted-foreground"} aria-hidden="true" />
                  <span className={x.active ? "flex-1 text-sm font-semibold" : "flex-1 text-sm font-semibold text-muted-foreground"} data-no-translate>
                    {`${x.code}/${x.name}`}
                  </span>
                  {!x.active && <Badge variant="secondary">Inactive</Badge>}
                  <Badge variant="outline" className="uppercase">
                    {x.division}
                  </Badge>
                  {x.id != null && (
                    <span className="inline-flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${x.code}/${x.name}`}
                        onClick={() => setDraft({ id: x.id, code: x.code, name: x.name, division: x.division, active: x.active })}
                      >
                        <Pencil aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={x.active ? `Deactivate ${x.code}/${x.name}` : `Activate ${x.code}/${x.name}`}
                        title={x.active ? "Deactivate: hides the plant, keeps its data" : "Activate"}
                        onClick={() => void toggle(x)}
                      >
                        <Power aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="sm" aria-label={`Delete ${x.code}/${x.name}`} onClick={() => void remove(x)}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <Dialog open={!!draft} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit plant" : "Add plant"}</DialogTitle>
            <DialogDescription>
              {draft?.id
                ? "The plant number links studies, scenarios and access to the plant, so it cannot be changed."
                : "Studies, scenarios and master data of a new plant start empty."}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pl-code">Number</Label>
                  <Input
                    id="pl-code"
                    value={draft.code}
                    maxLength={6}
                    readOnly={!!draft.id}
                    autoFocus={!draft.id}
                    onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                  />
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="pl-name">Name</Label>
                  <Input id="pl-name" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pl-div">Division</Label>
                <Input id="pl-div" list="pl-divisions" value={draft.division} maxLength={40} onChange={(e) => setDraft({ ...draft, division: e.target.value })} />
                <datalist id="pl-divisions">
                  {divisions.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <p className="text-xs text-muted-foreground">Pick an existing division or type a new name to create one.</p>
              </div>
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
    </div>
  );
}
