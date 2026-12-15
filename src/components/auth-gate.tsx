import { useEffect, type ReactNode } from "react";
import {
  EventType,
  InteractionType,
  type AuthenticationResult,
  type EventMessage,
} from "@azure/msal-browser";
import {
  MsalAuthenticationTemplate,
  MsalProvider,
  useMsal,
  type MsalAuthenticationResult,
} from "@azure/msal-react";
import { isAuthConfigured, loginRequest, msalInstance } from "@/lib/auth-config";

// Requires a Microsoft Entra ID sign-in before any of the app renders. Nothing
// inside <AuthGate> mounts (no route, no connector query) until MSAL holds an
// authenticated account for the configured tenant.

function GateMessage({ title, detail }: { title: string; detail: string }) {
  return (
    <div role="status" className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md space-y-2 text-center">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

function SigningIn() {
  return <GateMessage title="Signing in" detail="Redirecting to Microsoft sign-in…" />;
}

function SignInError({ error, login }: MsalAuthenticationResult) {
  return (
    <div role="alert" className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="text-lg font-semibold">Sign-in failed</h1>
        <p className="text-sm text-muted-foreground">
          {error?.errorCode ? `Error code: ${error.errorCode}` : "Could not complete sign-in."}
        </p>
        <button
          type="button"
          className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          onClick={() => void login(InteractionType.Redirect, loginRequest)}
        >
          Try again
        </button>
      </div>
    </div>
  );
}

// Keeps MSAL's active account in step with the signed-in user, so silent token
// calls and getActiveAccount() see the right account.
function ActiveAccountSync() {
  const { instance } = useMsal();
  useEffect(() => {
    if (!instance.getActiveAccount()) {
      const [first] = instance.getAllAccounts();
      if (first) instance.setActiveAccount(first);
    }
    const id = instance.addEventCallback((event: EventMessage) => {
      if (
        (event.eventType === EventType.LOGIN_SUCCESS ||
          event.eventType === EventType.ACQUIRE_TOKEN_SUCCESS) &&
        event.payload
      ) {
        const { account } = event.payload as AuthenticationResult;
        if (account) instance.setActiveAccount(account);
      }
    });
    return () => {
      if (id) instance.removeEventCallback(id);
    };
  }, [instance]);
  return null;
}

export function AuthGate({ children }: { children: ReactNode }) {
  if (!isAuthConfigured || !msalInstance) {
    return (
      <GateMessage
        title="Sign-in is not configured"
        detail="Set VITE_AZURE_AD_CLIENT_ID and VITE_AZURE_AD_TENANT_ID for this build. The app stays locked until Microsoft Entra ID sign-in is configured."
      />
    );
  }
  return (
    <MsalProvider instance={msalInstance}>
      <ActiveAccountSync />
      <MsalAuthenticationTemplate
        interactionType={InteractionType.Redirect}
        authenticationRequest={loginRequest}
        loadingComponent={SigningIn}
        errorComponent={SignInError}
      >
        {children}
      </MsalAuthenticationTemplate>
    </MsalProvider>
  );
}
