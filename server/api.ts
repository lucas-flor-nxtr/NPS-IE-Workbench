// /api routes. Every route authenticates the caller (Entra ID token) and then
// applies the authorization rules in authz.ts before touching the database.
import type { IncomingMessage, ServerResponse } from "node:http";
import { TABLES, type TableDef } from "../src/lib/data-schema";
import {
  canEditPlant,
  canManageUsers,
  canSetStatus,
  canWriteAccessRow,
  isAdmin,
  principalFrom,
  viewablePlants,
  type Principal,
} from "./authz";
import { authenticate, type Caller } from "./auth";
import * as db from "./db";
import { analyzeVideo, checkRate, videoAiConfigured } from "./video-ai";
import { BadRequest, pageSize, parseCursor, parseFilter, toColumnValues, toRecord, type StoredRow } from "./rows";

class Forbidden extends Error {
  readonly status = 403;
}
class NotFound extends Error {
  readonly status = 404;
}

const JSON_LIMIT = 1 * 1024 * 1024;
const IMPORT_LIMIT = 20 * 1024 * 1024;
const IMPORT_MAX_ROWS = 20_000;
const VIDEO_LIMIT = 16 * 1024 * 1024;

function send(res: ServerResponse, status: number, body?: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw new BadRequest("Content-Type must be application/json.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new BadRequest("Request body too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadRequest("Invalid JSON.");
  }
}

async function principalOf(caller: Caller): Promise<Principal> {
  return principalFrom(caller.email, caller.name, await db.accessRowFor(caller.email));
}

function tableOf(name: string): TableDef {
  if (!Object.hasOwn(TABLES, name)) throw new NotFound("Unknown table.");
  return TABLES[name];
}

const idOf = (s: string) => {
  if (!/^\d{1,10}$/.test(s)) throw new BadRequest("Invalid id.");
  return Number(s);
};

// ---------- read scope ----------

function readScope(def: TableDef, p: Principal): db.Where[] {
  const plants = viewablePlants(p);
  switch (def.scope) {
    case "catalog":
      return [];
    case "access":
      return canManageUsers(p) ? [] : [db.eq("Title", p.email, "me")];
    case "plant":
      return plants === null ? [] : [db.inList("Planta", plants, "vp")];
    case "study":
      return plants === null ? [] : [db.studyInPlants(plants)];
  }
}

// ---------- write checks ----------

async function plantOfRow(def: TableDef, row: Record<string, unknown>): Promise<string | null> {
  if (def.scope === "plant") return String(row.Planta ?? "");
  if (def.scope === "study") return db.studyPlant(String(row.ChaveDimensionamento ?? ""));
  return null;
}

async function assertCanWrite(
  def: TableDef,
  p: Principal,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  statusChange?: unknown,
) {
  switch (def.scope) {
    case "catalog":
      if (!isAdmin(p)) throw new Forbidden("Only admins manage plants.");
      return;
    case "access":
      if (!canWriteAccessRow(p, before, after)) throw new Forbidden("Not allowed to change this access.");
      return;
    case "plant":
    case "study":
      for (const row of [before, after]) {
        if (!row) continue;
        const plant = await plantOfRow(def, row);
        if (plant === null || !canEditPlant(p, plant)) throw new Forbidden("No edit access to this plant.");
      }
      // Approving (setting Status to "aprovado") needs a plant lead or an admin.
      if (statusChange !== undefined && !canSetStatus(p, statusChange)) {
        throw new Forbidden("Only a plant lead or an admin can approve.");
      }
  }
}

// ---------- handlers ----------

async function listItems(def: TableDef, p: Principal, url: URL) {
  const where = readScope(def, p);
  const filter = parseFilter(def, url.searchParams.get("filter"));
  if (filter) where.push(db.eq(filter.column, filter.value, "f"));
  const size = pageSize(url.searchParams.get("top") ?? undefined, url.searchParams.get("maxPageSize") ?? undefined);
  const page = await db.selectPage(def, where, parseCursor(url.searchParams.get("skipToken")), size);
  const rows = page.rows.map((r) => toRecord(def, r as StoredRow));
  const last = page.rows.at(-1)?.ID;
  return { value: rows, skipToken: page.more && last != null ? String(last) : undefined };
}

async function getVisible(def: TableDef, p: Principal, id: number): Promise<Record<string, unknown>> {
  const row = await db.selectById(def, id);
  if (!row) throw new NotFound("Item not found.");
  // Same visibility as the list: re-check the row against the read scope.
  const plants = viewablePlants(p);
  if (def.scope === "access" && !canManageUsers(p) && String(row.Title ?? "").trim().toLowerCase() !== p.email) throw new NotFound("Item not found.");
  if (plants !== null && (def.scope === "plant" || def.scope === "study")) {
    const plant = await plantOfRow(def, row);
    if (plant === null || !plants.includes(plant)) throw new NotFound("Item not found.");
  }
  return row;
}

async function importRows(def: TableDef, p: Principal, caller: Caller, body: unknown) {
  if (!isAdmin(p)) throw new Forbidden("Only admins can import data.");
  const { rows, replace } = (body ?? {}) as { rows?: unknown; replace?: unknown };
  if (!Array.isArray(rows) || rows.length > IMPORT_MAX_ROWS) throw new BadRequest(`rows must be an array of at most ${IMPORT_MAX_ROWS}.`);
  const values = rows.map((r, i) => {
    try {
      return toColumnValues(def, r);
    } catch (e) {
      throw new BadRequest(`Row ${i + 1}: ${(e as Error).message}`);
    }
  });
  if (replace === true) await db.clearTable(def);
  let inserted = 0;
  for (const v of values) {
    if (!Object.keys(v).length) continue;
    await db.insertRow(def, v, caller);
    inserted++;
  }
  return { inserted, replaced: replace === true };
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  try {
    const caller = await authenticate(req.headers.authorization);
    const p = await principalOf(caller);
    const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
    const method = req.method ?? "GET";

    // GET /api/me
    if (parts[0] === "me" && parts.length === 1 && method === "GET") {
      await db.touchUser(caller.email, caller.name);
      return send(res, 200, { mail: caller.email, userPrincipalName: caller.email, displayName: caller.name, id: caller.oid });
    }

    // GET /api/users?search=…&top=…  (people who used the app or have an access row)
    if (parts[0] === "users" && parts.length === 1 && method === "GET") {
      if (!canManageUsers(p)) throw new Forbidden("Not allowed.");
      const term = (url.searchParams.get("search") ?? "").trim().slice(0, 100);
      const top = Math.min(Math.max(Number(url.searchParams.get("top")) || 10, 1), 50);
      if (term.length < 2) return send(res, 200, { value: [] });
      const seen = new Set<string>();
      const value = (await db.searchUsers(term, top))
        .filter((u) => !seen.has(u.Email) && seen.add(u.Email))
        .map((u) => ({ Mail: u.Email, UserPrincipalName: u.Email, DisplayName: u.Nome ?? "", JobTitle: "" }));
      return send(res, 200, { value });
    }

    // GET /api/yamazumi/video-status → { configured }  ·  POST /api/yamazumi/video-analyze
    if (parts[0] === "yamazumi" && parts[1] === "video-status" && parts.length === 2 && method === "GET") {
      return send(res, 200, { configured: videoAiConfigured() });
    }
    if (parts[0] === "yamazumi" && parts[1] === "video-analyze" && parts.length === 2 && method === "POST") {
      if (!videoAiConfigured()) return send(res, 501, { error: { message: "Video analysis is not set up on the server." } });
      // O serviço de IA tem custo: só administradores e quem edita alguma planta (editor ou responsável).
      if (!(isAdmin(p) || (p.role !== null && p.role !== "visualizador" && p.plants.length > 0))) throw new Forbidden("Video analysis is for people who can edit a plant.");
      checkRate(caller.email);
      return send(res, 200, await analyzeVideo(await readJson(req, VIDEO_LIMIT)));
    }

    // POST /api/admin/import/:table
    if (parts[0] === "admin" && parts[1] === "import" && parts.length === 3 && method === "POST") {
      const def = tableOf(parts[2]);
      return send(res, 200, await importRows(def, p, caller, await readJson(req, IMPORT_LIMIT)));
    }

    // /api/tables/:table/items[/:id]
    if (parts[0] === "tables" && parts[2] === "items" && (parts.length === 3 || parts.length === 4)) {
      const def = tableOf(parts[1]);
      if (parts.length === 3 && method === "GET") return send(res, 200, await listItems(def, p, url));
      if (parts.length === 3 && method === "POST") {
        const values = toColumnValues(def, await readJson(req, JSON_LIMIT));
        await assertCanWrite(def, p, null, values, values.Status);
        return send(res, 201, toRecord(def, (await db.insertRow(def, values, caller)) as StoredRow));
      }
      const id = idOf(parts[3]);
      if (method === "GET") return send(res, 200, toRecord(def, (await getVisible(def, p, id)) as StoredRow));
      if (method === "PATCH") {
        const before = await getVisible(def, p, id);
        const changes = toColumnValues(def, await readJson(req, JSON_LIMIT));
        await assertCanWrite(def, p, before, { ...before, ...changes }, changes.Status);
        if (!Object.keys(changes).length) return send(res, 200, toRecord(def, before as StoredRow));
        const row = await db.updateRow(def, id, changes, caller);
        if (!row) throw new NotFound("Item not found.");
        return send(res, 200, toRecord(def, row as StoredRow));
      }
      if (method === "DELETE") {
        const before = await getVisible(def, p, id);
        await assertCanWrite(def, p, before, null);
        await db.deleteRow(def, id);
        return send(res, 204);
      }
    }
    throw new NotFound("Not found.");
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 400 || status === 401 || status === 403 || status === 404 || status === 429 || status === 501 || status === 502) {
      return send(res, status, { error: { message: (e as Error).message } });
    }
    console.error("[api] request failed:", req.method, url.pathname, e);
    return send(res, 500, { error: { message: "Internal error." } });
  }
}
