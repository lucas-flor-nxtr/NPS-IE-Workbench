// Authorization rules, enforced on the server for every API call. They mirror
// the rules the UI shows (src/lib/access.ts) so the UI and the API agree, but
// the API is the one that decides.
import { OWNER_EMAILS } from "../src/lib/data-schema";

export type Role = "admin" | "responsavel" | "editor" | "visualizador";

export interface Principal {
  email: string; // lower-case
  name: string;
  role: Role | null; // null = no access row
  plants: string[];
}

export const normEmail = (e: unknown) => String(e ?? "").trim().toLowerCase();
export const isOwner = (email: unknown) => OWNER_EMAILS.includes(normEmail(email));

export function asRole(r: unknown): Role {
  return r === "admin" || r === "responsavel" || r === "editor" ? r : "visualizador";
}

export function parsePlants(s: unknown): string[] {
  return String(s ?? "")
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Principal from the signed-in user's Acessos row (owners are always admin). */
export function principalFrom(
  email: string,
  name: string,
  row: { Perfil?: unknown; Plantas?: unknown } | null,
): Principal {
  if (isOwner(email)) return { email, name, role: "admin", plants: [] };
  if (!row) return { email, name, role: null, plants: [] };
  return { email, name, role: asRole(row.Perfil), plants: parsePlants(row.Plantas) };
}

export const isAdmin = (p: Principal) => p.role === "admin";
export const canManageUsers = (p: Principal) => p.role === "admin" || p.role === "responsavel";
export const canApprove = (p: Principal) => p.role === "admin" || p.role === "responsavel";

export function canViewPlant(p: Principal, plant: unknown): boolean {
  if (isAdmin(p)) return true;
  return p.role !== null && p.plants.includes(String(plant ?? "").trim());
}

export function canEditPlant(p: Principal, plant: unknown): boolean {
  if (isAdmin(p)) return true;
  if (p.role === null || p.role === "visualizador") return false;
  return p.plants.includes(String(plant ?? "").trim());
}

/** Plants the principal may read; `null` means all (admin). */
export function viewablePlants(p: Principal): string[] | null {
  return isAdmin(p) ? null : p.role === null ? [] : p.plants;
}

/**
 * Whether `p` may create, change or delete an Acessos row. `before` is the row
 * as stored (null on create); `after` the values it would have (null on delete).
 */
export function canWriteAccessRow(
  p: Principal,
  before: { Title?: unknown; Perfil?: unknown; Plantas?: unknown } | null,
  after: { Title?: unknown; Perfil?: unknown; Plantas?: unknown } | null,
): boolean {
  if (before && isOwner(before.Title)) return false;
  if (after && isOwner(after.Title)) return false;
  if (isAdmin(p)) return true;
  if (p.role !== "responsavel") return false;
  // A plant lead manages only editors and viewers, and only within their own plants.
  const within = (r: { Perfil?: unknown; Plantas?: unknown }) => {
    const role = asRole(r.Perfil);
    return (role === "editor" || role === "visualizador") && parsePlants(r.Plantas).every((x) => p.plants.includes(x));
  };
  return (!before || within(before)) && (!after || within(after));
}

/** An approved status may only be set by a plant lead or an admin. */
export function canSetStatus(p: Principal, status: unknown): boolean {
  return status !== "aprovado" || canApprove(p);
}
