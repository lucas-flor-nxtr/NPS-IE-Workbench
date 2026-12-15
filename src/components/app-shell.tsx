import { useEffect, useState, type MouseEvent } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { DatabaseZap, Factory, LogIn, LogOut, ShieldCheck } from "lucide-react";
import { canManageUsers, isAdmin, plantLabel, ROLE_LABEL, useMe, viewPlants, type Me } from "@/lib/access";
import { enterApp, setActivePlant, useEntered, useStoredPlant } from "@/lib/plant";
import { useCatalog, usePlantCatalogLoader } from "@/lib/plants";
import { PlantPicker } from "@/components/plant-picker";
import { usePlant89Seed } from "@/lib/plant89-seed";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/hooks/use-sign-out";
import logo from "@/assets/nexteer-logo.png";
import { LANG, LANGS, setLang, type Lang } from "@/lib/lang";
import { startTranslator } from "@/lib/translate-en";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Toaster } from "@/components/ui/sonner";
import { useConfirm } from "@/hooks/use-confirm";
import { useAppStore } from "@/lib/store";
import { routes } from "@/routes";
import { cn } from "@/lib/utils";

export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const signOut = useSignOut();
  const me = useMe();
  usePlantCatalogLoader(); // carrega divisões e plantas; re-renderiza o shell quando mudam
  useCatalog();
  usePlant89Seed(me.data); // estudos iniciais da planta 89 (Jaqueta e Gear), se ainda não existirem
  const navItems = routes.filter((r) => r.label);
  const plants = viewPlants(me.data);
  const stored = useStoredPlant();
  const entered = useEntered();
  const active = plants.includes(stored) ? stored : (plants[0] ?? "");
  // Entra direto, na última planta aberta, quando há uma lembrada (ou uma única planta).
  // A tela de entrada só aparece na primeira vez, sem planta lembrada.
  const inside = !!me.data?.row && plants.length > 0 && (entered || plants.length === 1 || plants.includes(stored));
  const changePlant = async (p: string) => {
    if (useAppStore.getState().unsaved) {
      const ok = await confirm({ title: "Sair sem salvar?", description: "As alterações não salvas serão perdidas.", confirmLabel: "Sair", destructive: true });
      if (!ok) return;
      useAppStore.getState().setUnsaved(false);
    }
    setActivePlant(p);
    navigate("/");
  };
  useEffect(() => startTranslator(), []);

  // Sair de um dimensionamento com alterações não salvas pede confirmação.
  const guard = async (e: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (!useAppStore.getState().unsaved) return;
    e.preventDefault();
    const ok = await confirm({
      title: "Sair sem salvar?",
      description: "As alterações não salvas serão perdidas.",
      confirmLabel: "Sair",
      destructive: true,
    });
    if (!ok) return;
    useAppStore.getState().setUnsaved(false);
    navigate(to);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:outline-2 focus:outline-ring"
      >
        Pular para o conteúdo
      </a>
      <header className="sticky top-0 z-30 border-b-4 border-primary bg-white text-neutral-900 dark:bg-white">
        <div className="mx-auto flex h-14 w-full max-w-[1680px] items-center gap-6 px-4 lg:px-6">
          <Link
            to="/"
            onClick={(e) => void guard(e, "/")}
            className="flex items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <img src={logo} alt="Nexteer Automotive" className="h-7 w-auto" />
            <span className="border-l border-neutral-300 pl-3 text-[15px] font-semibold tracking-tight">NPS/IE Workbench</span>
          </Link>
          {inside && (
          <nav aria-label="Principal">
            <ul className="flex items-center gap-1">
              {navItems.map((r) => {
                const current = pathname === r.path;
                const inSection = current || (r.path === "/buffer" && pathname.startsWith("/dimensionamentos")) || (r.path === "/yamazumi" && pathname.startsWith("/yamazumi/")) || (r.path === "/cadastros" && pathname.startsWith("/cadastros/"));
                const Icon = r.icon;
                return (
                  <li key={r.path}>
                    <Link
                      to={r.path}
                      onClick={(e) => void guard(e, r.path)}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        inSection
                          ? "bg-accent text-accent-foreground forced-colors:border forced-colors:border-[Highlight]"
                          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                      )}
                    >
                      {Icon && <Icon className="size-4" aria-hidden="true" />}
                      {r.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          )}
          <div className="ml-auto flex items-center gap-3">
            {inside && (
              <div className="flex items-center gap-2 text-sm font-medium">
                <Factory className="size-4 text-primary" aria-hidden="true" />
                {plants.length > 1 ? (
                  <PlantPicker plants={plants} value={active} onChange={(p) => void changePlant(p)} labelPrefix="Active" />
                ) : (
                  <span className="font-semibold" data-testid="planta-ativa">{`Planta ${plantLabel(active)}`}</span>
                )}
              </div>
            )}
            {inside && canManageUsers(me.data) && (
              <Link
                to="/acessos"
                onClick={(e) => void guard(e, "/acessos")}
                aria-current={pathname === "/acessos" ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium",
                  pathname === "/acessos" ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                Usuários e acessos
              </Link>
            )}
            {inside && isAdmin(me.data) && (
              <Link
                to="/importar"
                onClick={(e) => void guard(e, "/importar")}
                aria-current={pathname === "/importar" ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium",
                  pathname === "/importar" ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <DatabaseZap className="size-4" aria-hidden="true" />
                Importar dados
              </Link>
            )}
            <NativeSelect aria-label="Idioma" value={LANG} onChange={(e) => setLang(e.target.value as Lang)} className="w-40">
              {LANGS.map((l) => (
                <NativeSelectOption key={l.id} value={l.id}>
                  {l.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Button type="button" variant="ghost" size="sm" onClick={signOut} aria-label="Sair">
              <LogOut className="size-4" aria-hidden="true" />
              Sair
            </Button>
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col">
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className="flex-1"
        >
          {me.isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">Verificando acesso…</p>
          ) : me.error ? (
            <p role="alert" className="mx-auto max-w-xl p-6 text-sm">
              Não foi possível verificar o seu acesso. Recarregue a página ou fale com o administrador do app.
            </p>
          ) : !me.data?.row ? (
            <div className="mx-auto max-w-xl space-y-2 p-6 text-sm" data-testid="sem-acesso">
              <h1 className="text-lg font-semibold">Sem acesso</h1>
              <p>{`A sua conta (${me.data?.email ?? ""}) ainda não tem acesso a este app. Peça ao responsável da sua planta ou a um administrador para liberar.`}</p>
            </div>
          ) : !inside ? (
            <Welcome me={me.data} plants={plants} initial={active} />
          ) : (
            <Outlet context={{ plant: active }} />
          )}
        </motion.div>
      </main>
      {inside && me.data?.row && (
        <footer className="border-t bg-muted/40">
          <p className="mx-auto w-full max-w-[1680px] px-4 py-2 text-xs text-muted-foreground lg:px-6">
            <span data-no-translate>{me.data.name || me.data.email}</span>
            {` · ${ROLE_LABEL[me.data.row.role]} – ${me.data.row.role === "admin" ? "Todas as plantas" : `Planta ${me.data.row.plants.join(", ")}`}`}
          </p>
        </footer>
      )}
      <Toaster />
    </div>
  );
}

function Welcome({ me, plants, initial }: { me: Me | undefined; plants: string[]; initial: string }) {
  const [plant, setPlant] = useState(initial);
  return (
    <div className="flex min-h-[70vh] items-center justify-center p-6">
      <form
        className="w-full max-w-md space-y-5 rounded-xl border border-t-4 border-t-primary bg-card p-8 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          enterApp(plant);
        }}
      >
        <img src={logo} alt="Nexteer Automotive" className="h-10 w-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">NPS/IE Workbench</h1>
          <p className="text-sm text-muted-foreground">
            Olá, <span data-no-translate>{me?.name || me?.email}</span>
          </p>
        </div>
        <div className="space-y-1.5 text-sm font-medium">
          <span>Divisão e planta</span>
          <PlantPicker plants={plants} value={plant} onChange={setPlant} plantClassName="w-full" divisionClassName="w-36" className="[&>div:last-child]:flex-1 [&>div:last-child]:w-full" />
        </div>
        <Button type="submit" className="w-full">
          <LogIn aria-hidden="true" /> Entrar
        </Button>
      </form>
    </div>
  );
}

export default AppShell;
