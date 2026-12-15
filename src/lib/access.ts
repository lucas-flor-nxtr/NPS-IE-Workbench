// Perfis de acesso por planta (EMEASA). Guardados na lista Acessos do SharePoint e geridos no app.
// Atenção: o controle é feito pelo app; quem tiver acesso direto ao site do SharePoint pode editar por fora.
import { useQuery } from "@tanstack/react-query";
import { Acessos_048bfbService } from "../../generated/services/Acessos_048bfbService";
import { Office365UsersService } from "../../generated/services/Office365UsersService";
import { activeCodes, allCodes, plantLabel as catalogPlantLabel } from "./plants";

export type Role = "admin" | "responsavel" | "editor" | "visualizador";
export const ROLES: { id: Role; label: string; hint: string }[] = [
  { id: "admin", label: "Admin", hint: "All plants; edits everything and manages users" },
  { id: "responsavel", label: "Plant lead", hint: "Edits own plants and grants access in them" },
  { id: "editor", label: "Plant editor", hint: "Edits sizings of own plants" },
  { id: "visualizador", label: "Viewer", hint: "Views the plants granted, no editing" },
];

export interface AccessRow {
  id: number;
  email: string;
  name: string;
  role: Role;
  plants: string[];
}
export interface Me {
  email: string;
  name: string;
  row: AccessRow | null;
}

const norm = (e: string) => e.trim().toLowerCase();

// Proprietários do app: admin permanente em todas as plantas. Definido só no código;
// a lista de acessos e a tela não conseguem alterar, rebaixar ou remover.
export const OWNERS: { email: string; name: string }[] = [
  { email: "enzo.londero@nexteer.com", name: "Enzo Londero" },
  { email: "lucas.flor@nexteer.com", name: "Lucas Flor" },
];
export const isOwnerEmail = (e: string | undefined | null) => !!e && OWNERS.some((o) => o.email === norm(e));
const asRole = (r: unknown): Role => (r === "admin" || r === "responsavel" || r === "editor" ? r : "visualizador");
// Não filtra pelo catálogo: ele pode ainda estar carregando, e uma planta desativada não pode
// sumir do cadastro da pessoa. Quem decide o que aparece é viewPlants/editPlants.
const parsePlants = (s: unknown) =>
  String(s ?? "")
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export async function fetchAccessRows(): Promise<AccessRow[]> {
  const r = await Acessos_048bfbService.getAll({ top: 500 });
  if (!r.success) throw r.error;
  const rows: AccessRow[] = (r.data ?? []).map((x) => ({
    id: Number(x.ID),
    email: norm(String(x.Title ?? "")),
    name: String(x.Nome ?? ""),
    role: asRole(x.Perfil),
    plants: parsePlants(x.Plantas),
  }));
  // Proprietário: sempre admin de todas as plantas, mesmo que a lista tenha sido alterada ou apagada.
  const out = rows.map((x) => (isOwnerEmail(x.email) ? { ...x, role: "admin" as Role, plants: allCodes() } : x));
  OWNERS.forEach((o, i) => {
    if (!out.some((x) => x.email === o.email)) out.push({ id: -(i + 1), email: o.email, name: o.name, role: "admin", plants: allCodes() });
  });
  // Uma linha por e-mail (a primeira vale), para que duplicatas não sobreponham o proprietário.
  return out.filter((x, i) => out.findIndex((y) => y.email === x.email) === i);
}

export async function fetchMe(): Promise<Me> {
  const p = await Office365UsersService.MyProfile_V2("mail,displayName,userPrincipalName");
  if (!p.success) throw p.error;
  const emails = [p.data?.mail, p.data?.userPrincipalName].filter(Boolean).map((e) => norm(String(e)));
  const rows = await fetchAccessRows();
  const row = rows.find((r) => emails.includes(r.email)) ?? null;
  return { email: emails[0] ?? "", name: p.data?.displayName ?? "", row };
}

export const ACCESS_KEY = ["access", "me"];
export function useMe() {
  return useQuery({ queryKey: ACCESS_KEY, queryFn: fetchMe, staleTime: 5 * 60_000, retry: 1 });
}

// ---------- regras ----------
export const isAdmin = (me: Me | undefined) => me?.row?.role === "admin";
// Só plantas ativas do catálogo aparecem. Desativar uma planta a esconde sem apagar o acesso gravado.
export function viewPlants(me: Me | undefined): string[] {
  if (!me?.row) return [];
  const active = activeCodes();
  return me.row.role === "admin" ? active : me.row.plants.filter((p) => active.includes(p));
}
export function editPlants(me: Me | undefined): string[] {
  if (!me?.row || me.row.role === "visualizador") return [];
  const active = activeCodes();
  return me.row.role === "admin" ? active : me.row.plants.filter((p) => active.includes(p));
}
export const canView = (me: Me | undefined, plant: string) => isAdmin(me) || viewPlants(me).includes(plant.trim());
export const canEdit = (me: Me | undefined, plant: string) => isAdmin(me) || editPlants(me).includes(plant.trim());
export const canManageUsers = (me: Me | undefined) => me?.row?.role === "admin" || me?.row?.role === "responsavel";
// Responsável gere só editores e visualizadores das suas plantas.
export function canManageRow(me: Me | undefined, row: { role: Role; plants: string[]; email?: string }): boolean {
  if (isOwnerEmail(row.email)) return false;
  if (isAdmin(me)) return true;
  if (me?.row?.role !== "responsavel") return false;
  return (row.role === "editor" || row.role === "visualizador") && row.plants.every((p) => me.row!.plants.includes(p));
}
export function grantableRoles(me: Me | undefined): Role[] {
  return isAdmin(me) ? ["admin", "responsavel", "editor", "visualizador"] : ["editor", "visualizador"];
}

// ---------- gravação ----------
export async function saveAccess(row: Omit<AccessRow, "id"> & { id?: number }) {
  if (isOwnerEmail(row.email) || (row.id != null && row.id <= 0)) throw new Error("owner-locked");
  const fields = { Title: norm(row.email), Nome: row.name, Perfil: row.role, Plantas: row.plants.join(",") };
  const r = row.id ? await Acessos_048bfbService.update(String(row.id), fields) : await Acessos_048bfbService.create(fields);
  if (!r.success) throw r.error;
}
export async function deleteAccess(id: number, email?: string) {
  if (id <= 0 || isOwnerEmail(email)) throw new Error("owner-locked");
  await Acessos_048bfbService.delete(String(id));
}
export async function searchPeople(term: string): Promise<{ email: string; name: string; job: string }[]> {
  if (term.trim().length < 2) return [];
  const r = await Office365UsersService.SearchUserV2(term.trim(), 8, true);
  if (!r.success) throw r.error;
  return (r.data?.value ?? [])
    .map((u) => ({ email: String(u.Mail ?? u.UserPrincipalName ?? ""), name: String(u.DisplayName ?? ""), job: String(u.JobTitle ?? "") }))
    .filter((u) => u.email);
}

// ---------- plantas, aprovação e planta ativa ----------
// Rótulo "89/Porto Alegre"; o catálogo está em plants.ts.
export const plantLabel = catalogPlantLabel;
export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", responsavel: "Plant lead", editor: "Plant editor", visualizador: "Viewer" };
// Só o responsável da planta e o admin aprovam um estudo.
export const canApprove = (me: Me | undefined, plant: string) =>
  isAdmin(me) || (me?.row?.role === "responsavel" && me.row.plants.includes(plant.trim()));

export const STATUSES = ["rascunho", "revisao", "aprovado"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { rascunho: "Rascunho", revisao: "Em revisão", aprovado: "Aprovado" };
export const asStatus = (s: unknown): Status => (s === "revisao" || s === "aprovado" ? s : "rascunho");
