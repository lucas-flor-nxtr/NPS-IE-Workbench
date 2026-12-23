// Carga em massa do Master data por Excel (só administradores): baixa o modelo, lê a planilha, mostra o que será
// criado/completado/ignorado e só grava depois de confirmar. As novas linhas vão pelo endpoint de carga do
// administrador (o servidor recusa quem não é admin); os campos vazios de itens já cadastrados são completados.
// O modelo tem uma aba por assunto (Células, Famílias, Máquinas, Fluxo de células, Fluxo de máquinas); as ligações
// (célula→célula e máquina→máquina) são gravadas na tabela FluxoPlanta. O formato antigo (Tipo/Nome) ainda é aceito.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { plantLabel } from "@/lib/access";
import { apiFetch } from "@/lib/api/api-fetch";
import { updateDictItem, type DictItem } from "@/lib/dictionary";
import { LANG } from "@/lib/lang";
import { BULK_MAX_ROWS, buildTemplate, countBy, countFlow, parseBulkSheets, planBulk, planFlow, templateDataFrom, toImportRows, type BulkAction, type FlowAction } from "@/lib/master-bulk";
import type { PlantLink } from "@/lib/plant-flow-graph";
import { fetchPlantLinks, plantLinksKey, savePlantLinks, type StoredLink } from "@/lib/plant-links-store";
import { MAX_FILE_BYTES, readWorkbook, XlsxError, type XSheet } from "@/lib/xlsx-read";

const CHUNK = 500;
const FILE_ERRORS: Record<string, string> = {
  PROTECTED: "This file is protected by a password or a sensitivity label. Save an unprotected copy and try again.",
  NOT_XLSX: "This is not an Excel (.xlsx) file.",
  TOO_BIG: "The file is too big.",
  BROKEN: "The file could not be read. Open it in Excel, save it again as .xlsx and retry.",
};

export function BulkUploadDialog({ plant, items, by, onClose, onDone }: { plant: string; items: DictItem[]; by: string; onClose: () => void; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const qc = useQueryClient();
  const [plan, setPlan] = useState<BulkAction[] | null>(null);
  const [flow, setFlow] = useState<{ actions: FlowAction[]; next: PlantLink[]; stored: StoredLink[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const n = plan ? countBy(plan) : null;
  const nf = flow ? countFlow(flow.actions) : null;
  type Counts = { add: number; fill: number; same: number; error: number };
  const groups: { label: string; c: Counts }[] = [];
  const mp = plan ?? [];
  for (const [label, kind] of [["Cells", "celula"], ["Families", "modelo"], ["Machines", "maquina"]] as const) {
    const part = mp.filter((p) => p.row.kind === kind);
    if (part.length) groups.push({ label, c: countBy(part) });
  }
  const fp = flow?.actions ?? [];
  for (const [label, kind] of [["Cell flow", "celula"], ["Machine flow", "maquina"]] as const) {
    const part = fp.filter((p) => p.row.kind === kind);
    const c = countFlow(part);
    if (part.length) groups.push({ label, c: { add: c.add, fill: c.merge, same: c.same, error: c.error } });
  }
  const otherErrors = mp.filter((p) => !p.row.kind).length + fp.filter((p) => !p.row.kind).length;
  if (otherErrors) groups.push({ label: "Other rows", c: { add: 0, fill: 0, same: 0, error: otherErrors } });
  const problems = [
    ...mp.filter((p) => p.action === "error").map((p) => ({ sheet: p.row.sheet ?? "", line: p.row.line, name: p.row.name, why: p.why })),
    ...fp.filter((p) => p.action === "error").map((p) => ({ sheet: p.row.sheet ?? "", line: p.row.line, name: [p.row.from, p.row.to].filter(Boolean).join(" → "), why: p.why })),
  ];
  const toSend = (n ? n.add + n.fill : 0) + (nf ? nf.add + nf.merge : 0);

  /** Sem `withData` baixa o modelo em branco; com `withData` já vem com as células, famílias, máquinas e ligações da planta. */
  const download = async (withData: boolean) => {
    try {
      const data = withData ? templateDataFrom(items, (await fetchPlantLinks(plant)).map((s) => s.link)) : undefined;
      const bytes = await buildTemplate(LANG, data);
      const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${LANG === "pt" ? "Master-data-modelo" : "Master-data-template"}${withData ? `-${plant.replace(/[^\w-]+/g, "")}` : ""}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Could not create the template.");
    }
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    setPlan(null);
    setFlow(null);
    setFileName(f.name);
    try {
      if (f.size > MAX_FILE_BYTES) throw new XlsxError("TOO_BIG");
      const wb = await readWorkbook(await f.arrayBuffer());
      const sheets: XSheet[] = [];
      for (const name of wb.sheetNames) sheets.push(await wb.loadSheet(name));
      const { master, flow: flowRows, tooBig } = parseBulkSheets(sheets);
      if (!master && !flowRows) return void setError("Could not find any sheet of the template (Cells, Families, Machines, Cell flow or Machine flow). Use the template.");
      if (!(master?.length || flowRows?.length)) return void setError("The file has the title rows but no items below them.");
      if (tooBig) return void setError(`A sheet has more than ${BULK_MAX_ROWS} rows. Split it into smaller files.`);
      const masterPlan = master ? planBulk(master, items) : [];
      setPlan(master ? masterPlan : null);
      if (flowRows?.length) {
        const stored = await fetchPlantLinks(plant);
        const planned = planFlow(flowRows, items, masterPlan, stored.map((s) => s.link));
        setFlow({ ...planned, stored });
      }    } catch (e) {
      setError(e instanceof XlsxError ? FILE_ERRORS[e.code] : FILE_ERRORS.BROKEN);
    }
  };

  const apply = async () => {
    if (!plan && !flow) return;
    setBusy(true);
    let step: "master" | "flow" = "master";
    try {
      const rows = plan ? toImportRows(plant, plan, by) : [];
      for (let i = 0; i < rows.length; i += CHUNK) {
        await apiFetch<{ inserted: number }>("/api/admin/import/cadastros_048bfb", { method: "POST", body: { rows: rows.slice(i, i + CHUNK), replace: false } });
      }
      for (const p of plan ?? []) {
        if (p.action !== "fill" || !p.existing || !p.patch) continue;
        await updateDictItem(p.existing.id, p.patch);
      }
      step = "flow";
      if (flow && nf && nf.add + nf.merge > 0) await savePlantLinks(plant, flow.stored, flow.next, by);
      const parts = [`${rows.length} added, ${n?.fill ?? 0} completed`];
      if (nf) parts.push(`${nf.add} connection${nf.add === 1 ? "" : "s"} added, ${nf.merge} updated`);
      toast.success(`Master data updated: ${parts.join("; ")}.`);
      onDone();
      void qc.invalidateQueries({ queryKey: plantLinksKey(plant) });
      onClose();
    } catch {
      toast.error(
        step === "flow"
          ? "The connections could not be saved. The Master data items were saved; upload the file again to retry the connections."
          : "The upload stopped before the end. Items already saved are skipped if you upload the same file again.",
      );
      onDone();
      void qc.invalidateQueries({ queryKey: plantLinksKey(plant) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bulk upload to Master data</DialogTitle>
          <DialogDescription>{`Plant ${plantLabel(plant)}. Administrators only. Adds cells, families, machines and flow connections from an Excel file; nothing that exists is deleted or overwritten.`}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => void download(true)}>
              <Download aria-hidden="true" /> Download with current data
            </Button>
            <Button type="button" variant="outline" onClick={() => void download(false)}>
              <Download aria-hidden="true" /> Download the empty template
            </Button>
            <Button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>
              <FileSpreadsheet aria-hidden="true" /> Choose the Excel file
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx,.xlsm" className="sr-only" aria-label="Excel file" onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = "";
              }} />
            {fileName && <span className="text-sm text-muted-foreground" data-no-translate>{fileName}</span>}
          </div>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          {groups.length > 0 && (
            <div className="min-w-0 space-y-3">
              <Table aria-label="Upload summary">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">List</TableHead>
                    <TableHead scope="col" className="text-right">To add</TableHead>
                    <TableHead scope="col" className="text-right">To complete</TableHead>
                    <TableHead scope="col" className="text-right">Already there</TableHead>
                    <TableHead scope="col" className="text-right">With problems</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((g) => (
                    <TableRow key={g.label}>
                      <TableCell>{g.label}</TableCell>
                      <TableCell className="text-right tabular-nums" data-no-translate>{g.c.add}</TableCell>
                      <TableCell className="text-right tabular-nums" data-no-translate>{g.c.fill}</TableCell>
                      <TableCell className="text-right tabular-nums" data-no-translate>{g.c.same}</TableCell>
                      <TableCell className="text-right tabular-nums text-red-700" data-no-translate>{g.c.error}</TableCell>
                    </TableRow>
                  ))}                </TableBody>
              </Table>
              {n && n.fill > 0 && <p className="text-xs text-muted-foreground">To complete: machines already in Master data that have no cell, OEE or changeover get the values from the file. Filled-in values are kept.</p>}
              {nf && nf.merge > 0 && <p className="text-xs text-muted-foreground">Flow, to complete: the pair is already connected, so the family from the file is added to the existing connection.</p>}
              {problems.length > 0 && (
                <div className="max-h-56 overflow-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">Sheet</TableHead>
                        <TableHead scope="col">Row</TableHead>
                        <TableHead scope="col">Name</TableHead>
                        <TableHead scope="col">Problem</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {problems.slice(0, 100).map((p) => (
                        <TableRow key={`${p.sheet}-${p.line}`}>
                          <TableCell data-no-translate>{p.sheet}</TableCell>
                          <TableCell className="tabular-nums" data-no-translate>{p.line}</TableCell>
                          <TableCell className="whitespace-normal" data-no-translate>{p.name || "—"}</TableCell>
                          <TableCell className="whitespace-normal text-sm">{p.why}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {problems.length > 0 && <p className="text-xs text-muted-foreground">Rows with problems are skipped; the other rows are uploaded.</p>}
            </div>
          )}        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={busy || toSend === 0} onClick={() => void apply()}>
            {busy ? "Uploading…" : n || nf ? `Upload ${toSend} item${toSend === 1 ? "" : "s"}` : "Upload"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
