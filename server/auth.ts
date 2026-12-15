// Verifies the caller's Microsoft Entra ID token (sent by the browser as
// `Authorization: Bearer <id token>`): signature against the tenant's published
// keys, issuer = the Nexteer tenant, audience = this app's client id, not
// expired. Only then is the request treated as that user.
import { createRemoteJWKSet, jwtVerify } from "jose";
import { config } from "./config";
import { normEmail } from "./authz";

export class Unauthorized extends Error {
  readonly status = 401;
}

const { tenantId, clientId } = config.entra;
const jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));
const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;

export interface Caller {
  email: string;
  name: string;
  oid: string;
}

export async function authenticate(authorization: string | undefined): Promise<Caller> {
  const m = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(authorization ?? "");
  if (!m) throw new Unauthorized("Missing bearer token.");
  let payload;
  try {
    ({ payload } = await jwtVerify(m[1], jwks, { issuer, audience: clientId, algorithms: ["RS256"], clockTolerance: 60 }));
  } catch {
    throw new Unauthorized("Invalid or expired token.");
  }
  if (payload.tid !== tenantId) throw new Unauthorized("Wrong tenant.");
  const email = normEmail(payload.preferred_username ?? payload.email ?? payload.upn);
  if (!email || !email.includes("@")) throw new Unauthorized("Token has no user e-mail.");
  return { email, name: String(payload.name ?? ""), oid: String(payload.oid ?? "") };
}
