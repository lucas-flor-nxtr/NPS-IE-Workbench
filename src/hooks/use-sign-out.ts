import { useMsal } from "@azure/msal-react";

// Signs the current user out of the app (and of the Entra ID session for it).
// Must be used under <AuthGate> (src/components/auth-gate.tsx).
export function useSignOut(): () => void {
  const { instance } = useMsal();
  return () => {
    void instance.logoutRedirect({ account: instance.getActiveAccount() ?? undefined });
  };
}
