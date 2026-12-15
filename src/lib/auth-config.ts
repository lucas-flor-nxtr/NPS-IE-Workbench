import {
  BrowserCacheLocation,
  LogLevel,
  PublicClientApplication,
  type Configuration,
  type RedirectRequest,
} from "@azure/msal-browser";

// Microsoft Entra ID (Azure AD) sign-in for the whole app.
//
// Values come from build-time env vars (see .env.example):
//   VITE_AZURE_AD_CLIENT_ID     App registration (SPA) client id. Required.
//   VITE_AZURE_AD_TENANT_ID     Nexteer tenant id. Required: only accounts of
//                               this tenant can sign in.
//   VITE_AZURE_AD_REDIRECT_URI  Optional. Defaults to the page's origin; it must
//                               be registered as a SPA redirect URI.
//
// When the client or tenant id is missing the app does NOT render: the gate
// shows a configuration error instead (fail closed).

const clientId = (import.meta.env.VITE_AZURE_AD_CLIENT_ID ?? "").trim();
const tenantId = (import.meta.env.VITE_AZURE_AD_TENANT_ID ?? "").trim();
const redirectUri =
  (import.meta.env.VITE_AZURE_AD_REDIRECT_URI ?? "").trim() || window.location.origin;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isAuthConfigured: boolean = GUID.test(clientId) && GUID.test(tenantId);

export const msalConfig: Configuration = {
  auth: {
    clientId,
    authority: `https://login.microsoftonline.com/${tenantId}`,
    redirectUri,
    postLogoutRedirectUri: redirectUri,
  },
  cache: {
    cacheLocation: BrowserCacheLocation.SessionStorage,
  },
  system: {
    loggerOptions: {
      piiLoggingEnabled: false,
      logLevel: LogLevel.Warning,
      loggerCallback: (level, message, containsPii) => {
        if (containsPii) return;
        if (level === LogLevel.Error) console.error("[auth]", message);
        else if (level === LogLevel.Warning) console.warn("[auth]", message);
      },
    },
  },
};

export const loginRequest: RedirectRequest = {
  // Standard sign-in only (granted by Catalyst; no admin consent). The app's own
  // API accepts the resulting ID token (audience = this app's client id).
  scopes: ["openid", "profile", "email"],
};

// Built only when configured, so a missing id never reaches MSAL.
export const msalInstance: PublicClientApplication | null = isAuthConfigured
  ? new PublicClientApplication(msalConfig)
  : null;
