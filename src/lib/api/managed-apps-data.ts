// Drop-in replacement for `@microsoft/managed-apps/data`: vite.config.ts
// aliases that module here, so the generated connector services in generated/
// run unchanged while every call goes to the app's own API (/api, Azure SQL).
//   SharePoint-list services → /api/tables/{dataSource}/items
//   Office 365 Users         → /api/me (MyProfile_V2), /api/users (SearchUserV2)
import type { IOperationResult } from "@microsoft/managed-apps/data";
import { apiFetch } from "@/lib/api/api-fetch";

type GetAllOptions = { maxPageSize?: number; top?: number; filter?: string; skipToken?: string };
type ExecuteRequest = { connectorOperation: { tableName: string; operationName: string; parameters?: unknown } };

const ok = <T>(data: T, skipToken?: string): IOperationResult<T> => ({ success: true, data, ...(skipToken ? { skipToken } : {}) });
const fail = <T>(error: unknown): IOperationResult<T> => ({
  success: false,
  data: undefined as T,
  error: error instanceof Error ? error : new Error(String(error)),
});

const items = (name: string) => `/api/tables/${encodeURIComponent(name)}/items`;
const itemId = (id: string) => {
  if (!/^\d+$/.test(String(id))) throw new Error("Invalid item id.");
  return String(id);
};

export function getClient(_dataSources?: unknown) {
  void _dataSources; // the server owns the table list (src/lib/data-schema.ts)
  return {
    async retrieveMultipleRecordsAsync<T>(name: string, options: GetAllOptions = {}): Promise<IOperationResult<T[]>> {
      try {
        const q = new URLSearchParams();
        if (options.filter) q.set("filter", options.filter);
        if (options.maxPageSize !== undefined) q.set("maxPageSize", String(options.maxPageSize));
        if (options.top !== undefined) q.set("top", String(options.top));
        if (options.skipToken) q.set("skipToken", options.skipToken);
        const r = await apiFetch<{ value: T[]; skipToken?: string }>(`${items(name)}?${q}`);
        // `top` alone means "at most N" (no paging), like the connector.
        const paged = options.maxPageSize !== undefined || options.top === undefined;
        return ok(r.value, paged ? r.skipToken : undefined);
      } catch (e) {
        return fail(e);
      }
    },

    async retrieveRecordAsync<T>(name: string, id: string): Promise<IOperationResult<T>> {
      try {
        return ok(await apiFetch<T>(`${items(name)}/${itemId(id)}`));
      } catch (e) {
        return fail(e);
      }
    },

    async createRecordAsync<TIn, TOut>(name: string, record: TIn): Promise<IOperationResult<TOut>> {
      try {
        return ok(await apiFetch<TOut>(items(name), { method: "POST", body: record }));
      } catch (e) {
        return fail(e);
      }
    },

    async updateRecordAsync<TIn, TOut>(name: string, id: string, changed: TIn): Promise<IOperationResult<TOut>> {
      try {
        return ok(await apiFetch<TOut>(`${items(name)}/${itemId(id)}`, { method: "PATCH", body: changed }));
      } catch (e) {
        return fail(e);
      }
    },

    // Throws on failure so a failed delete is never silently taken as done.
    async deleteRecordAsync(name: string, id: string): Promise<IOperationResult<void>> {
      await apiFetch<void>(`${items(name)}/${itemId(id)}`, { method: "DELETE" });
      return ok(undefined);
    },

    async executeAsync<TIn, TOut>(request: ExecuteRequest & { connectorOperation: { parameters?: TIn } }): Promise<IOperationResult<TOut>> {
      try {
        const { tableName, operationName, parameters } = request.connectorOperation;
        const params = (parameters ?? {}) as Record<string, unknown>;
        if (tableName === "office365users" && operationName === "MyProfile_V2") return ok(await apiFetch<TOut>("/api/me"));
        if (tableName === "office365users" && operationName === "SearchUserV2") {
          const q = new URLSearchParams({ search: String(params.searchTerm ?? ""), top: String(params.top ?? 10) });
          return ok(await apiFetch<TOut>(`/api/users?${q}`));
        }
        throw new Error(`Operation "${operationName}" is not available in this app.`);
      } catch (e) {
        return fail(e);
      }
    },
  };
}
