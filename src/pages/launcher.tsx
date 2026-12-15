import { Link, useOutletContext } from "react-router-dom";
import { ArrowRight, BookMarked, ChartColumnStacked, Layers } from "lucide-react";
import { useMe } from "@/lib/access";
import { plantLabel } from "@/lib/access";
import { canManageDictionary } from "@/lib/dictionary";

const MODULES = [
  {
    to: "/buffer",
    icon: Layers,
    title: "WIP Buffer",
    text: "Size the WIP buffers between cells: changeover cycle, campaign, boxes per buffer and recommendations.",
    soon: false,
  },
  {
    to: "/yamazumi",
    icon: ChartColumnStacked,
    title: "Yamazumi",
    text: "Operator balance per cell: work elements, bottleneck, balancing efficiency and rebalancing simulation.",
    soon: false,
  },
];

export function LauncherPage() {
  const plant = useOutletContext<{ plant: string } | undefined>()?.plant ?? "";
  const me = useMe();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-10 lg:px-6" id="conteudo">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Choose a module</h1>
        <p className="text-sm text-muted-foreground">{`Plant ${plantLabel(plant)}`}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {MODULES.map((m) => (
          <li key={m.to}>
            <Link
              to={m.to}
              className="group flex h-full flex-col gap-4 rounded-xl border border-t-4 border-t-primary bg-card p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="flex size-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <m.icon className="size-6" aria-hidden="true" />
              </span>
              <span className="space-y-1.5">
                <span className="flex items-center gap-2 text-lg font-semibold">
                  {m.title}
                  {m.soon && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">In development</span>}
                </span>
                <span className="block text-sm text-muted-foreground">{m.text}</span>
              </span>
              <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary">
                Open <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        to="/cadastros"
        className="flex items-center gap-4 rounded-xl border bg-muted/40 p-4 text-sm transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <BookMarked className="size-5 text-primary" aria-hidden="true" />
        <span className="flex-1">
          <span className="font-semibold">Master data</span>
          <span className="block text-muted-foreground">
            {canManageDictionary(me.data, plant)
              ? "Lines, cells, models and machines of this plant, shared by both modules. You can correct, merge and deactivate items."
              : "Lines, cells, models and machines of this plant, shared by both modules."}
          </span>
        </span>
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </Link>
    </div>
  );
}
