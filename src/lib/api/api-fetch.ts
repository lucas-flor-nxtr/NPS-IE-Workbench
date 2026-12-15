import { InteractionRequiredAuthError } from "@azure/msal-browser";
import { loginRequest, msalInstance } from "@/lib/auth-config";

// Calls the app's own API (/api, same origin) as the signed-in user: the
// Microsoft Entra ID token from MSAL goes in the Authorization header and the
// server verifies it.

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function idToken(): Promise<string> {
  if (!msalInstance) throw new ApiError(401, "Sign-in is not configured.");
  const account = msalInstance.getActiveAccount() ?? msalInstance.getAllAccounts()[0];
  if (!account) throw new ApiError(401, "No signed-in account.");
  const exp = Number(account.idTokenClaims?.exp ?? 0);
  const expiresSoon = exp * 1000 - Date.now() < 5 * 60_000;
  try {
    const r = await msalInstance.acquireTokenSilent({ ...loginRequest, account, forceRefresh: expiresSoon });
    return r.idToken;
  } catch (e) {
    if (e instanceof InteractionRequiredAuthError) await msalInstance.acquireTokenRedirect({ ...loginRequest, account });
    throw e;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function apiFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!path.startsWith("/api/")) throw new ApiError(400, "Invalid API path.");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(path, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${await idToken()}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    // 503 = the server is still preparing the database right after a deploy.
    if (res.status === 503 && attempt < 4) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const json: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const message = (json as { error?: { message?: string } } | undefined)?.error?.message ?? res.statusText;
      throw new ApiError(res.status, message);
    }
    return json as T;
  }
}
