import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { NamePicker } from "@/components/name-picker";
import { plantLabel, useMe } from "@/lib/access";
import { canAddToDictionary, ensureInDictionary, useDictionary, useRefreshDictionary } from "@/lib/dictionary";
import { emptyData, uid } from "@/lib/yamazumi-domain";
import { groupRevisions, makeCopy } from "@/lib/yamazumi-revisions";
import { newYKey, saveYScenario, useYScenarios, yListKey, type YScenario } from "@/lib/yamazumi-store";

/** Novo cenário em branco ou a partir da cópia de outro cenário da planta (`from` = chave do cenário de origem). */
export function NewScenario({ plant, onClose, from = "" }: { plant: string; onClose: () => void; from?: string }) {
  const me = useMe();
  const dict = useDictionary(plant);
  const all = useYScenarios(plant).data ?? [];
  const qc = useQueryClient();
  const navigate = useNavigate();
  const refreshDict = useRefreshDictionary();
  const initialSrc = from ? all.find((x) => x.key === from) : undefined;
  const [source, setSource] = useState(initialSrc?.key ?? "");
  const [name, setName] = useState(initialSrc ? copyName(initialSrc) : "");
  const [cell, setCell] = useState(initialSrc?.cell ?? "");
  const [desc, setDesc] = useState(initialSrc?.description ?? "");
  const [ops, setOps] = useState("3");
  const [busy, setBusy] = useState(false);
  const by = me.data?.name || me.data?.email || "";
  const cells = (dict.data ?? []).filter((i) => i.kind === "celula" && i.active);
  const src = source ? all.find((x) => x.key === source) : undefined;
  // uma opção por trabalho (a revisão mais nova), em ordem de célula e nome
  const bases = groupRevisions(all)
    .map((g) => g[0])
    .sort((a, b) => a.cell.localeCompare(b.cell, undefined, { numeric: true }) || a.name.localeCompare(b.name));
  const pick = (key: string) => {
    setSource(key);
    const s = all.find((x) => x.key === key);
    if (!s) return;
    setName((n) => n || copyName(s));
    setCell((c) => c || s.cell);
    setDesc((d) => d || s.description);
  };
  const create = async () => {
    if (!name.trim()) return void toast.error("Enter a scenario name.");
    if (!cell.trim()) return void toast.error("Choose or type a cell.");
    setBusy(true);
    try {
      const key = newYKey();
      let sc: YScenario;
      if (src) sc = makeCopy(src, key, by, { name: name.trim(), cell: cell.trim(), description: desc }, uid);
      else {
        const n = Math.max(1, Math.min(30, Math.round(Number(ops) || 1)));
        const data = emptyData();
        data.operators = Array.from({ length: n }, (_, i) => ({ id: uid(), label: `Op ${i + 1}` }));
        sc = { key, plant, line: "", cell: cell.trim(), name, description: desc, status: "rascunho", revision: 1, lineage: key, targetCt: null, data, ctSeconds: null, efficiency: null, modifiedBy: by, modified: "" };
      }
      await saveYScenario(sc, by);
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
          <DialogDescription>{`Plant ${plantLabel(plant)}. Families and work elements are added in the scenario.`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {bases.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="y-base">Start from</Label>
              <NativeSelect id="y-base" value={source} onChange={(e) => pick(e.target.value)} className="w-full">
                <NativeSelectOption value="">Blank scenario</NativeSelectOption>
                {bases.map((b) => (
                  <NativeSelectOption key={b.key} value={b.key}>
                    {`${b.cell} · ${b.name} (Rev. ${b.revision})`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <p className="text-xs text-muted-foreground">
                {src
                  ? "Copies the operators, families, work elements and times as a new Draft (Rev. 1). The original is not changed. To improve the same work and compare, use New revision instead."
                  : "Or copy an existing scenario of this plant and adjust it."}
              </p>
            </div>
          )}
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
              <Input id="y-ops" type="number" min={1} max={30} disabled={!!src} value={src ? String(src.data.operators.length) : ops} onChange={(e) => setOps(e.target.value)} />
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

const copyName = (s: YScenario) => `${s.name} (copy)`.slice(0, 120);
