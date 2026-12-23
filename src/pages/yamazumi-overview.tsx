import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { fmtPct, fmtS, Y_STATUS } from "@/lib/yamazumi-format";
import { overviewRows, sortRows, type OverviewSort } from "@/lib/yamazumi-overview";
import type { YScenario } from "@/lib/yamazumi-store";

/** Visão da planta: um trabalho por linha, com CT contra o alvo, eficiência e operadores, para ver onde vale a pena melhorar. */
export function PlantOverview({ scenarios }: { scenarios: YScenario[] }) {
  const [by, setBy] = useState<OverviewSort>("gap");
  const rows = useMemo(() => sortRows(overviewRows(scenarios), by), [scenarios, by]);
  if (!rows.length) return <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No scenario matches the filters.</div>;
  const withTarget = rows.filter((r) => r.gap !== null);
  const above = withTarget.filter((r) => (r.gap ?? 0) > 0.05).length;
  const effs = rows.map((r) => r.efficiency).filter((e): e is number => e !== null);
  const avg = effs.length ? effs.reduce((t, e) => t + e, 0) / effs.length : null;
  const stat = (label: string, value: string, tone?: string) => (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums", tone)} data-no-translate>
        {value}
      </p>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stat("Scenarios", String(rows.length))}
        {stat("Above target", `${above} / ${withTarget.length}`, above ? "text-primary" : "text-emerald-700")}
        {stat("Meeting target", `${withTarget.length - above} / ${withTarget.length}`, withTarget.length - above ? "text-emerald-700" : undefined)}
        {stat("Average efficiency", fmtPct(avg))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">One row per scenario: the approved revision, or the latest one if none is approved.</p>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Sort by</span>
          <NativeSelect aria-label="Sort by" value={by} onChange={(e) => setBy(e.target.value as OverviewSort)} className="w-60">
            <NativeSelectOption value="gap">Biggest gap to target first</NativeSelectOption>
            <NativeSelectOption value="efficiency">Lowest efficiency first</NativeSelectOption>
            <NativeSelectOption value="cell">Cell and scenario</NativeSelectOption>
          </NativeSelect>
        </label>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table className="text-sm [&_th]:whitespace-normal [&_th]:align-bottom">
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead scope="col">Cell</TableHead>
              <TableHead scope="col">Scenario</TableHead>
              <TableHead scope="col">Status</TableHead>
              <TableHead scope="col" className="text-right">
                Operators
              </TableHead>
              <TableHead scope="col" className="text-right">
                Minimum operators
              </TableHead>
              <TableHead scope="col" className="text-right">
                Scenario CT
              </TableHead>
              <TableHead scope="col" className="text-right">
                Target CT
              </TableHead>
              <TableHead scope="col" className="text-right">
                Gap to target
              </TableHead>
              <TableHead scope="col" className="whitespace-normal">
                Balance efficiency
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.s.key}>
                <TableCell>
                  <span className="block font-medium" data-no-translate>
                    {r.s.cell}
                  </span>
                </TableCell>
                <TableCell>
                  <Link to={`/yamazumi/${r.s.key}`} className="underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" data-no-translate>
                    {r.s.name}
                    <span className="ml-1.5 text-xs text-muted-foreground">{`Rev. ${r.s.revision}`}</span>
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className={Y_STATUS[r.s.status].cls}>
                    {Y_STATUS[r.s.status].label}
                  </Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums" data-no-translate>
                  {r.operators}
                </TableCell>
                <TableCell className={cn("text-right tabular-nums", r.minOperators !== null && r.minOperators < r.operators ? "font-semibold text-emerald-700" : "text-muted-foreground")} data-no-translate>
                  {r.minOperators ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums" data-no-translate>
                  {fmtS(r.ct)}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground" data-no-translate>
                  {r.s.targetCt ? fmtS(r.s.targetCt) : "—"}
                </TableCell>
                <TableCell className={cn("text-right font-semibold tabular-nums", r.gap === null ? "text-muted-foreground" : r.gap > 0.05 ? "text-primary" : "text-emerald-700")} data-no-translate>
                  {r.gap === null ? "—" : r.gap > 0.05 ? `+${r.gap.toFixed(1)} s` : r.gap < -0.05 ? `−${Math.abs(r.gap).toFixed(1)} s` : "0"}
                </TableCell>
                <TableCell>
                  {r.efficiency === null ? (
                    "—"
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-14 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div className={cn("h-full", r.efficiency >= 0.85 ? "bg-emerald-500" : r.efficiency >= 0.7 ? "bg-amber-400" : "bg-primary")} style={{ width: `${Math.min(100, Math.max(0, r.efficiency * 100))}%` }} />
                      </div>
                      <span className="tabular-nums" data-no-translate>
                        {fmtPct(r.efficiency)}
                      </span>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
