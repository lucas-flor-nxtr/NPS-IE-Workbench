import type { ReactElement } from "react";
import { BookMarked, ChartColumnStacked, Layers, type LucideIcon } from "lucide-react";
import { HomePage } from "@/pages/home";
import { DimensionamentoPage } from "@/pages/dimensionamento";
import { AcessosPage } from "@/pages/acessos";
import { LauncherPage } from "@/pages/launcher";
import { YamazumiPage } from "@/pages/yamazumi";
import { YamazumiCenarioPage } from "@/pages/yamazumi-cenario";
import { CadastrosPage } from "@/pages/cadastros";
import { PlantasPage } from "@/pages/plantas";
import { ImportarPage } from "@/pages/importar";

export interface AppRoute {
  /** "/" is the index route; others are paths under the shell. */
  path: string;
  element: ReactElement;
  /** Optional nav metadata — set these only for routes that should appear in a
   *  navbar/sidebar (the shell ships none by default; map over `routes` when you
   *  add one). Omit for detail/utility routes that aren't top-level nav targets. */
  label?: string;
  icon?: LucideIcon;
}

// Single source of truth for routes. Add a page = add ONE entry here.
// `App.tsx` builds <Routes> from this array; when you add a navbar or sidebar,
// map over `routes` (e.g. filter to entries with a `label`) so the router and
// the nav can never drift out of sync. `not-found` is wired in App.tsx.
export const routes: AppRoute[] = [
  { path: "/", element: <LauncherPage /> },
  { path: "/buffer", element: <HomePage />, label: "WIP Buffer", icon: Layers },
  { path: "/yamazumi", element: <YamazumiPage />, label: "Yamazumi", icon: ChartColumnStacked },
  { path: "/yamazumi/:chave", element: <YamazumiCenarioPage /> },
  { path: "/cadastros", element: <CadastrosPage />, label: "Master data", icon: BookMarked },
  { path: "/cadastros/plantas", element: <PlantasPage /> },
  { path: "/dimensionamentos/:chave", element: <DimensionamentoPage /> },
  { path: "/acessos", element: <AcessosPage /> },
  { path: "/importar", element: <ImportarPage /> },
];
