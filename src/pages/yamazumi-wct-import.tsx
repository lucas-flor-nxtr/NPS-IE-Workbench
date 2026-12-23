// Novo cenário a partir da tabela WCT da Nexteer (Excel): lê o arquivo, mostra o resumo e cria o cenário em rascunho.
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { NamePicker } from "@/components/name-picker";
import { canAddToDictionary, ensureInDictionary, useDictionary, useRefreshDictionary } from "@/lib/dictionary";
import { useMe } from "@/lib/access";
import { LANG } from "@/lib/lang";
import { downloadWctTemplate } from "@/lib/wct-template";
import { buildFromWct, parseWctFile, WCT_ERROR_TEXT, type WctFile, type WctParsed } from "@/lib/wct-excel-import";
import { XlsxError } from "@/lib/xlsx-read";
import { emptyData } from "@/lib/yamazumi-domain";
import { fmtS } from "@/lib/yamazumi-format";
import { newYKey, saveYScenario, yListKey } from "@/lib/yamazumi-store";

const STATION_PREFIX = LANG === "pt" ? "Estação" : "Station";

/** Ciclo de cada operador (tudo menos máquina), para o usuário conferir com o Excel antes de criar. */
function cycles(p: WctParsed): number[] {
  const out = Array.from({ length: p.operatorCount }, () => 0);
  for (const r of p.rows) if (r.type !== "MACHINE") out[r.operator] += r.seconds;
  return out;
}

export function ImportWctDialog({ plant, onClose }: { plant: string; onClose: () => void }) {
  const me = useMe();
  const dict = useDictionary(plant);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const refreshDict = useRefreshDictionary();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<WctFile | null>(null);
  const [fileName, setFileName] = useState("");
  const [sheetIdx, setSheetIdx] = useState(0);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [cell, setCell] = useState("");
  const [model, setModel] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const by = me.data?.name || me.data?.email || "";
  const cells = (dict.data ?? []).filter((i) => i.kind === "celula" && i.active);
  const sheet = file?.sheets[sheetIdx] ?? null;

  const fill = (p: WctParsed, base: string) => {
    setName(p.processName || base);
    setModel(p.project || p.processName || base);
    setDesc(p.titles.map((t, i) => (t ? `Op ${i + 1}: ${t}` : "")).filter(Boolean).join("\n"));
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    setFile(null);
    setSheetIdx(0);
    try {
      const parsed = await parseWctFile(await f.arrayBuffer());
      setFileName(f.name);
      if (!parsed.sheets.length) return void setError(WCT_ERROR_TEXT.NO_ROWS);
      setFile(parsed);
      fill(parsed.sheets[0], f.name.replace(/\.[^.]+$/, ""));
    } catch (err) {
      setError(WCT_ERROR_TEXT[err instanceof XlsxError ? err.code : "BROKEN"]);
    }
  };

  const create = async () => {
    if (!sheet) return;
    if (!name.trim()) return void toast.error("Enter a scenario name.");
    if (!cell.trim()) return void toast.error("Choose or type a cell.");
    if (!model.trim()) return void toast.error(WCT_ERROR_TEXT.NO_MODEL);
    const built = buildFromWct(sheet, model.trim(), STATION_PREFIX);
    if (built.error) return void toast.error(WCT_ERROR_TEXT[built.error]);
    setBusy(true);
    try {
      const key = newYKey();
      const data = emptyData();
      data.models = [{ model: model.trim(), mixPercent: 100 }];
      data.operators = built.operators;
      data.elements = built.elements;
      await saveYScenario(
        { key, plant, line: "", cell: cell.trim(), name: name.trim(), description: desc, status: "rascunho", revision: 1, lineage: key, targetCt: sheet.targetCt, data, ctSeconds: null, efficiency: null, modifiedBy: by, modified: "" },
        by,
      );
      // Célula e modelo entram no Master data; as estações ficam pendentes até o usuário escolher a máquina certa.
      if (canAddToDictionary(me.data, plant)) {
        const added = await ensureInDictionary(plant, [{ kind: "celula", name: cell }, { kind: "modelo", name: model.trim() }], by);
        if (added) toast.info(`${added} new item(s) added to Master data.`);
        void refreshDict(plant);
      }
      void qc.invalidateQueries({ queryKey: yListKey(plant) });
      toast.success(`${built.elements.length} element(s) imported.`);
      if (built.stations.length) toast.info(`${built.stations.length} temporary station(s): use Define machines to choose the right machine.`);
      navigate(`/yamazumi/${key}`);
    } catch {
      toast.error("Could not create in SharePoint. Try again.");
      setBusy(false);
    }
  };

  const cyc = sheet ? cycles(sheet) : [];
  const stations = sheet ? new Set(sheet.rows.map((r) => r.station).filter(Boolean)) : new Set<string>();
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import WCT (Excel)</DialogTitle>
          <DialogDescription>Create a scenario from the Nexteer WCT table (SWC sheet, .xlsx or .xlsm). Times are the average of the readings.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".xlsx,.xlsm" className="sr-only" tabIndex={-1} aria-label="WCT Excel file" onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void pick(f);
              }}
            />
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <FileSpreadsheet aria-hidden="true" /> Choose Excel file
            </Button>
            <Button type="button" variant="ghost" onClick={() => void downloadWctTemplate().catch(() => toast.error("Could not download the template. Try again."))}>
              <Download aria-hidden="true" /> WCT Excel template
            </Button>
            {fileName && (
              <span className="truncate text-sm text-muted-foreground" data-no-translate>
                {fileName}
              </span>
            )}
          </div>
          {error && (
            <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {error}
            </p>
          )}
          {sheet && file && (
            <>
              {file.sheets.length > 1 && (
                <div className="space-y-1.5">
                  <Label htmlFor="w-aba">Sheet</Label>
                  <NativeSelect
                    id="w-aba"
                    value={String(sheetIdx)}
                    onChange={(e) => {
                      const i = Number(e.target.value);
                      setSheetIdx(i);
                      fill(file.sheets[i], fileName.replace(/\.[^.]+$/, ""));
                    }}
                  >
                    {file.sheets.map((s, i) => (
                      <NativeSelectOption key={s.sheetName} value={String(i)}>
                        {s.sheetName}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <p className="font-medium">{`${sheet.operatorCount} operator(s) · ${sheet.rows.length} element(s) · ${stations.size} station(s)${sheet.targetCt ? ` · takt ${fmtS(sheet.targetCt)}` : ""}`}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Operator cycles (without machine time):{" "}
                  <span className="tabular-nums">{cyc.map((c, i) => `Op ${i + 1} ${fmtS(c)}`).join(" · ")}</span>
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  <li>Categories were set by activity: Manual and Machine are VA, Walk and Wait are NVA. Review them in the scenario.</li>
                  {stations.size > 0 && <li>{`${stations.size} temporary station(s) will stay pending until you choose the right machine for each.`}</li>}
                  {sheet.excelMaxCt !== null && Math.abs(Math.max(0, ...cyc) - sheet.excelMaxCt) >= 0.5 && (
                    <li className="font-medium text-amber-800">{`The Excel shows a Max Operator CT of ${fmtS(sheet.excelMaxCt)}, but the readings give ${fmtS(Math.max(0, ...cyc))} (difference ${fmtS(Math.abs(Math.max(0, ...cyc) - sheet.excelMaxCt))}). The app uses the readings.`}</li>
                  )}
                  {sheet.issues.excelSkipped.length > 0 && (
                    <li>{`${sheet.issues.excelSkipped.length} row(s) are not counted in the Excel totals (empty total cells). Here they are counted from the readings. Excel rows: ${sheet.issues.excelSkipped.slice(0, 10).join(", ")}${sheet.issues.excelSkipped.length > 10 ? "…" : ""}`}</li>
                  )}
                  {sheet.issues.noType.length > 0 && <li>{`${sheet.issues.noType.length} row(s) without a type were taken as Manual.`}</li>}
                  {sheet.issues.noTime.length > 0 && <li>{`${sheet.issues.noTime.length} row(s) have no time readings, so their time is empty.`}</li>}
                  {sheet.piecesPerCycle !== null && sheet.piecesPerCycle > 1 && <li>{`The file has ${sheet.piecesPerCycle} pieces per cycle. Times are kept per cycle.`}</li>}
                </ul>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="w-nome">Scenario name</Label>
                  <Input id="w-nome" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="w-modelo">Family</Label>
                  <Input id="w-modelo" value={model} maxLength={80} onChange={(e) => setModel(e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="w-celula">Cell</Label>
                  <NamePicker id="w-celula" value={cell} options={cells.map((c) => c.name)} otherLabel="Other (type a new cell)…" placeholder="Type the cell name" onChange={setCell} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="w-desc">Description (optional)</Label>
                  <Textarea id="w-desc" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
                </div>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!sheet || busy} onClick={() => void create()}>
            {busy ? "Creating…" : "Create scenario"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
