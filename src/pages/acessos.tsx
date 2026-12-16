import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConnectorErrorState, LoadingState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import {
  canManageRow,
  canManageUsers,
  deleteAccess,
  isOwnerEmail,
  editPlants,
  fetchAccessRows,
  grantableRoles,
  isAdmin,
  ROLES,
  saveAccess,
  searchPeople,
  useMe,
  type AccessRow,
  type Role,
} from "@/lib/access";
import { activeCodes, allCodes, groupByDivision, plantLabel, useCatalog } from "@/lib/plants";

// `manual`: typed by email (not found in the search), so the name is editable.
type Draft = { id?: number; email: string; name: string; role: Role; plants: string[]; manual?: boolean };
const roleLabel = (r: Role) => ROLES.find((x) => x.id === r)?.label ?? r;

// The search only finds people already known to the app (access list or who
// signed in before): the app has no permission to search the whole directory.
// Anyone else is added by their Nexteer email; sign-in still requires the
// person's account in the Nexteer tenant.
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const nameFromEmail = (email: string) =>
  email
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");

export function AcessosPage() {
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const catalog = useCatalog();
  const rows = useQuery({ queryKey: ["access", "rows"], queryFn: fetchAccessRows, enabled: canManageUsers(me.data) });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const people = useQuery({ queryKey: ["people", term], queryFn: () => searchPeople(term), enabled: !!draft && !draft.id && term.trim().length >= 2 });

  if (me.isLoading) return <LoadingState />;
  if (!canManageUsers(me.data))
    return <p className="mx-auto max-w-3xl p-6 text-sm text-muted-foreground">Only Admins and Plant leads can manage users.</p>;

  const myPlants = isAdmin(me.data) ? activeCodes() : editPlants(me.data);
  const groups = groupByDivision(catalog.filter((x) => myPlants.includes(x.code)));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["access"] });
  };
  const save = async () => {
    if (!draft) return;
    if (!EMAIL_RE.test(draft.email)) return void toast.error("Choose a person.");
    if (!draft.name.trim()) return void toast.error("Enter the person's name.");
    if (draft.role !== "admin" && !draft.plants.length) return void toast.error("Choose at least one plant.");
    if (isOwnerEmail(draft.email)) return void toast.error("This person is the app owner. Their access cannot be changed.");
    if (!draft.id && rows.data?.some((r) => r.email === draft.email.toLowerCase()))
      return void toast.error("This person already has access. Edit the existing row.");
    setBusy(true);
    try {
      await saveAccess({ ...draft, name: draft.name.trim(), plants: draft.role === "admin" ? allCodes() : draft.plants });
      toast.success("Access saved.");
      setDraft(null);
      refresh();
    } catch {
      toast.error("Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (r: AccessRow) => {
    const ok = await confirm({ title: `Remove access for ${r.name || r.email}?`, description: "The person will no longer open the app's sizings.", confirmLabel: "Remove", destructive: true });
    if (!ok) return;
    try {
      await deleteAccess(r.id, r.email);
      toast.success("Access removed.");
      refresh();
    } catch {
      toast.error("Could not remove. Try again.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-6 lg:px-6" id="conteudo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Users and access</h1>
          <p className="text-sm text-muted-foreground">
            {`${myPlants.length} plants in ${groups.length} ${groups.length === 1 ? "division" : "divisions"}. `}
            {isAdmin(me.data) ? "You are an Admin." : `You manage plants ${myPlants.join(", ")}.`}
          </p>
          {/* Data import (CSV) is an admin-only tool, reached only from here. */}
          {isAdmin(me.data) && (
            <Link to="/importar" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Import data (CSV)
            </Link>
          )}
        </div>
        <Button
          onClick={() => {
            setTerm("");
            setDraft({ email: "", name: "", role: "editor", plants: myPlants.length === 1 ? [...myPlants] : [] });
          }}
        >
          <Plus aria-hidden="true" /> Add person
        </Button>
      </div>

      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        {ROLES.map((r) => (
          <li key={r.id} className="rounded-lg border p-2.5">
            <span className="font-medium">{r.label}</span> <span className="text-muted-foreground">— {r.hint}</span>
          </li>
        ))}
      </ul>

      {rows.isLoading ? (
        <LoadingState />
      ) : rows.error ? (
        <ConnectorErrorState error={rows.error} connector="SharePoint" className="rounded-lg border py-6" />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Person</TableHead>
                <TableHead scope="col">Role</TableHead>
                <TableHead scope="col">Plants</TableHead>
                <TableHead scope="col" className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows.data ?? [])
                .slice()
                .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
                .map((r) => {
                  const can = canManageRow(me.data, r) && r.email !== me.data?.email;
                  return (
                    <TableRow key={r.id}>
                      <TableHead scope="row" className="font-medium" data-no-translate>
                        {r.name || r.email}
                        <span className="block text-xs font-normal text-muted-foreground">{r.email}</span>
                      </TableHead>
                      <TableCell>
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <Badge variant="outline">{roleLabel(r.role)}</Badge>
                          {isOwnerEmail(r.email) && (
                            <Badge className="gap-1" title="Permanent admin. Cannot be changed or removed.">
                              <Lock aria-hidden="true" className="size-3" />
                              Owner
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums">{r.role === "admin" ? "All" : r.plants.join(", ") || "—"}</TableCell>
                      <TableCell className="text-right">
                        {can && (
                          <span className="inline-flex gap-1">
                            <Button variant="ghost" size="sm" aria-label={`Edit ${r.name || r.email}`} onClick={() => setDraft({ ...r })}>
                              <Pencil aria-hidden="true" />
                            </Button>
                            <Button variant="ghost" size="sm" aria-label={`Remove ${r.name || r.email}`} onClick={() => void remove(r)}>
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit access" : "Add person"}</DialogTitle>
            <DialogDescription>Sign-in uses the person's Nexteer account.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              {draft.id ? (
                <p className="text-sm font-medium" data-no-translate>
                  {draft.name} <span className="text-muted-foreground">({draft.email})</span>
                </p>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-sm" htmlFor="busca-pessoa">
                    Search by name or email
                  </label>
                  <Input id="busca-pessoa" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. Maria Silva or maria.silva@nexteer.com" />
                  {draft.email && (
                    <p className="text-sm" data-no-translate>
                      Selected: <strong>{draft.name}</strong> ({draft.email})
                    </p>
                  )}
                  <ul className="max-h-40 space-y-1 overflow-y-auto" data-no-translate>
                    {(people.data ?? []).map((p) => (
                      <li key={p.email}>
                        <button
                          type="button"
                          className="w-full rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
                          onClick={() => setDraft({ ...draft, email: p.email, name: p.name, manual: false })}
                        >
                          {p.name} <span className="text-muted-foreground">· {p.email}{p.job ? ` · ${p.job}` : ""}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {people.isFetching && <p className="text-xs text-muted-foreground">Searching…</p>}
                  {(() => {
                    const typed = term.trim().toLowerCase();
                    if (EMAIL_RE.test(typed) && typed !== draft.email && !(people.data ?? []).some((p) => p.email.toLowerCase() === typed))
                      return (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDraft({ ...draft, email: typed, name: nameFromEmail(typed), manual: true })}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                          <span>{`Add ${typed}`}</span>
                        </Button>
                      );
                    if (typed.length >= 2 && !EMAIL_RE.test(typed) && !people.isFetching && !(people.data ?? []).length)
                      return <p className="text-xs text-muted-foreground">Not found? Type the person's full Nexteer email to add them.</p>;
                    return null;
                  })()}
                  {draft.manual && (
                    <label className="flex flex-col gap-1.5 text-sm">
                      Name
                      <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                    </label>
                  )}
                </div>
              )}
              <label className="flex flex-col gap-1.5 text-sm">
                Role
                <NativeSelect value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}>
                  {grantableRoles(me.data).map((r) => (
                    <NativeSelectOption key={r} value={r}>
                      {roleLabel(r)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {draft.role !== "admin" && (
                <fieldset className="space-y-1.5">
                  <legend className="text-sm">Plants</legend>
                  <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                    {groups.map((g) => {
                      const codes = g.plants.map((x) => x.code);
                      const picked = codes.filter((c) => draft.plants.includes(c));
                      const all = picked.length === codes.length;
                      return (
                        <div key={g.division} className="rounded-lg border p-2.5">
                          <label className="flex items-center gap-1.5 text-sm font-semibold">
                            <Checkbox
                              checked={all ? true : picked.length > 0 ? "indeterminate" : false}
                              onCheckedChange={() =>
                                setDraft({
                                  ...draft,
                                  plants: all
                                    ? draft.plants.filter((x) => !codes.includes(x))
                                    : [...new Set([...draft.plants, ...codes])].sort(),
                                })
                              }
                            />
                            {`${g.division} – whole division`}
                          </label>
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 pl-6">
                            {g.plants.map((x) => (
                              <label key={x.code} className="flex items-center gap-1.5 text-sm">
                                <Checkbox
                                  checked={draft.plants.includes(x.code)}
                                  onCheckedChange={(c) =>
                                    setDraft({
                                      ...draft,
                                      plants: c ? [...new Set([...draft.plants, x.code])].sort() : draft.plants.filter((y) => y !== x.code),
                                    })
                                  }
                                />
                                {plantLabel(x.code)}
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

