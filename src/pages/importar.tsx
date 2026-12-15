import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { useConfirm } from "@/hooks/use-confirm";
import { isAdmin, useMe } from "@/lib/access";
import { apiFetch } from "@/lib/api/api-fetch";
import { autoMatch, buildRows, parseCsv, type CsvTable } from "@/lib/csv-import";
import { TABLES } from "@/lib/data-schema";

const CHUNK = 2000;
const TABLE_KEYS = Object.keys(TABLES);

// Admin-only: loads data exported from the old SharePoint lists (CSV) into
// the app's database, one table at a time.
export function ImportarPage() {
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [tableKey, setTableKey] = useState(TABLE_KEYS[0]);
  const [csv, setCsv] = useState<CsvTable | null>(null);
  const [fileName, setFileName] = useState("");
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const def = TABLES[tableKey];
  const columns = Object.keys(def.columns);
  const rows = useMemo(() => (csv ? buildRows(csv, def.columns, mapping) : []), [csv, def, mapping]);

  if (me.isPending) return <LoadingState className="p-6" />;
  if (me.isError) return <ErrorState className="p-6" description="Could not check your access." />;
  if (!isAdmin(me.data)) return <EmptyState className="p-6" title="Admins only" description="Only admins can import data." />;

  function pickTable(key: string) {
    setTableKey(key);
    if (csv) setMapping(autoMatch(Object.keys(TABLES[key].columns), csv.headers));
  }

  async function pickFile(file: File | undefined) {
    if (!file) return;
    const parsed = parseCsv(await file.text());
    setCsv(parsed);
    setFileName(file.name);
    setMapping(autoMatch(columns, parsed.headers));
    setLog([]);
  }

  async function runImport() {
    if (!csv || !rows.length) return;
    if (replace) {
      const ok = await confirm({
        title: `Replace all data in ${def.table}?`,
        description: `Existing rows in ${def.table} are deleted and replaced by the ${rows.length} rows of ${fileName}.`,
        confirmLabel: "Replace",
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    let total = 0;
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const r = await apiFetch<{ inserted: number }>(`/api/admin/import/${tableKey}`, {
          method: "POST",
          body: { rows: rows.slice(i, i + CHUNK), replace: replace && i === 0 },
        });
        total += r.inserted;
      }
      setLog((l) => [...l, `${def.table}: ${total} rows imported${replace ? " (replaced)" : ""}.`]);
      toast.success(`${total} rows imported into ${def.table}.`);
      await qc.invalidateQueries();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLog((l) => [...l, `${def.table}: stopped after ${total} rows — ${msg}`]);
      toast.error(`Import failed: ${msg}`);
    } finally {
      setBusy(false);
    }
  }

  const unmatched = columns.filter((c) => (mapping[c] ?? -1) < 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <h1 className="text-xl font-semibold">Import data</h1>
        <p className="text-sm text-muted-foreground">
          In SharePoint, open each list, choose Export → Export to CSV, and import the file into the matching table here.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="imp-table">Table</Label>
          <NativeSelect id="imp-table" value={tableKey} onChange={(e) => pickTable(e.target.value)} className="w-64">
            {TABLE_KEYS.map((k) => (
              <NativeSelectOption key={k} value={k}>
                {`${TABLES[k].table} (list ${TABLES[k].label})`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="imp-file">CSV file</Label>
          <Input id="imp-file" type="file" accept=".csv,text/csv" onChange={(e) => void pickFile(e.target.files?.[0])} className="w-72" />
        </div>
      </div>

      {!csv ? (
        <EmptyState icon={FileUp} title="No file selected" description="Choose a CSV exported from the SharePoint list." />
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="font-medium">Columns</h2>
            <p className="text-sm text-muted-foreground">
              {`${csv.rows.length} rows in ${fileName}. Match each table column to a CSV column; unmatched columns stay empty.`}
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table column</TableHead>
                  <TableHead>CSV column</TableHead>
                  <TableHead>First value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {columns.map((c) => (
                  <TableRow key={c}>
                    <TableCell className="font-mono text-sm">{c}</TableCell>
                    <TableCell>
                      <NativeSelect
                        aria-label={`CSV column for ${c}`}
                        size="sm"
                        value={String(mapping[c] ?? -1)}
                        onChange={(e) => setMapping((m) => ({ ...m, [c]: Number(e.target.value) }))}
                        className="w-56"
                      >
                        <NativeSelectOption value="-1">— none —</NativeSelectOption>
                        {csv.headers.map((h, i) => (
                          <NativeSelectOption key={`${h}-${i}`} value={String(i)}>
                            {h || `(column ${i + 1})`}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell className="max-w-64 truncate text-sm text-muted-foreground">
                      {rows[0]?.[c] === undefined || rows[0]?.[c] === null ? "" : String(rows[0][c])}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {unmatched.length > 0 && <p className="text-sm text-muted-foreground">{`Not matched: ${unmatched.join(", ")}`}</p>}
          </section>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Checkbox id="imp-replace" checked={replace} onCheckedChange={(v) => setReplace(v === true)} />
              <Label htmlFor="imp-replace">Replace the data already in this table</Label>
            </div>
            <Button type="button" onClick={() => void runImport()} disabled={busy || !rows.length}>
              <Upload className="size-4" aria-hidden="true" />
              {busy ? "Importing…" : `Import ${rows.length} rows`}
            </Button>
          </div>
        </>
      )}

      {log.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label="Import results">
          {log.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
