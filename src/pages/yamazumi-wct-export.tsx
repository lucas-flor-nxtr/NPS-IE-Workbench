import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import templateUrl from "@/assets/wct-template.xlsm?url";
import { exportFileName, exportModelOptions, exportWctToExcel, ROW_CAPACITY, WCT_EXPORT_ERROR_TEXT, WctExportError } from "@/lib/wct-excel-export";
import type { YScenario } from "@/lib/yamazumi-store";

const MIME = "application/vnd.ms-excel.sheet.macroEnabled.12";

/** Baixa o cenário preenchido no modelo oficial da Nexteer (07-1-5-F53). Com mais de um modelo, pergunta qual exportar. */
export function ExportWctExcelButton({ scenario, className }: { scenario: YScenario; className?: string }) {
  const options = exportModelOptions(scenario.data);
  const [open, setOpen] = useState(false);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (chosen: string) => {
    setBusy(true);
    try {
      const res = await fetch(templateUrl);
      if (!res.ok) throw new Error("template");
      const template = new Uint8Array(await res.arrayBuffer());
      const out = await exportWctToExcel(template, { name: scenario.name, data: scenario.data, targetCt: scenario.targetCt, model: chosen });
      const url = URL.createObjectURL(new Blob([out.bytes.slice().buffer as ArrayBuffer], { type: MIME }));
      const a = document.createElement("a");
      a.href = url;
      a.download = exportFileName(scenario.name);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast.success(`Exported ${out.elements} element(s) from ${out.operators} operator(s) to the Nexteer WCT template.`);
      if (out.omitted.length) toast.warning(`The Excel table holds ${ROW_CAPACITY} rows, so these operators were left out: ${out.omitted.map((o) => `${o.operator} (${o.elements})`).join(", ")}.`, { duration: 15000 });
      if (out.machineNumbers.length) toast.info(`Machine numbers in the Excel table: ${out.machineNumbers.map((m) => `${m.no} = ${m.name}`).join(", ")}`, { duration: 15000 });
      if (out.noTime.length) toast.warning(`${out.noTime.length} element(s) have no time and were exported empty.`);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof WctExportError ? WCT_EXPORT_ERROR_TEXT[e.code] : "Could not export to Excel. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (options.length > 1) {
      setModel(options[0].value);
      setOpen(true);
    } else void run(options[0]?.value ?? "");
  };

  return (
    <>
      <Button variant="outline" className={className} disabled={busy || !scenario.data.elements.length} onClick={start}>
        <FileSpreadsheet aria-hidden="true" /> {busy ? "Exporting…" : "Export to Excel (Nexteer WCT)"}
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && !busy && setOpen(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Export to Excel (Nexteer WCT)</DialogTitle>
              <DialogDescription>Fills the official Nexteer WCT template: macros and charts are kept, and Excel recalculates the totals when the file opens. The table holds one family at a time.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="wct-export-model">Family to export</Label>
              <NativeSelect id="wct-export-model" value={model} onChange={(e) => setModel(e.target.value)}>
                {options.map((o) => (
                  <NativeSelectOption key={o.value} value={o.value}>
                    {o.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button disabled={busy} onClick={() => void run(model)}>
                {busy ? "Exporting…" : "Export"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
