// Estações provisórias vindas da importação do Excel (só o número da estação vem na planilha):
// aviso no cenário e janela para escolher a máquina certa de cada uma.
import { useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NamePicker } from "@/components/name-picker";
import { fmtS } from "@/lib/yamazumi-format";
import type { PendingStation } from "@/lib/wct-stations";

export function PendingStationsBanner({ stations, canDefine, onOpen }: { stations: PendingStation[]; canDefine: boolean; onOpen: () => void }) {
  if (!stations.length) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p>
        <span className="font-medium">{`${stations.length} temporary station(s) from the Excel import:`}</span> <span data-no-translate>{stations.map((s) => s.name).join(", ")}</span>.{" "}
        <span className="text-amber-800">Choose the right machine for each one. Until then they are not added to Master data.</span>
      </p>
      {canDefine && (
        <Button size="sm" variant="outline" onClick={onOpen}>
          <MapPin aria-hidden="true" /> Define machines
        </Button>
      )}
    </div>
  );
}

export function PendingStationsDialog({
  stations,
  options,
  onApply,
  onClose,
}: {
  stations: PendingStation[];
  options: string[];
  onApply: (chosen: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const done = Object.values(chosen).filter((v) => v.trim()).length;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Define machines</DialogTitle>
          <DialogDescription>The Excel table only has the station number. Pick the machine for each station, or type a new one. Stations left empty stay pending.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
          {stations.map((st, i) => (
            <li key={st.name} className="grid grid-cols-[1fr_14rem] items-center gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" data-no-translate>
                  {st.name}
                </p>
                <p className="text-xs text-muted-foreground">{`${st.count} element(s)${st.seconds > 0 ? ` · ${fmtS(st.seconds)}` : ""}`}</p>
              </div>
              <NamePicker
                id={`st-${i}`}
                aria-label={`Machine for ${st.name}`}
                value={chosen[st.name] ?? ""}
                options={options}
                otherLabel="Other (type a new machine)…"
                placeholder="Type the machine name"
                onChange={(v) => setChosen((c) => ({ ...c, [st.name]: v }))}
              />
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={done === 0} onClick={() => onApply(chosen)}>
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
