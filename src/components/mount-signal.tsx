import { useEffect } from "react";
import { postAppMountedToCoworkParent } from "@/lib/app-mounted-transport";

// First-paint signal to the Cowork host (see the comment above its mount in main.tsx).
export function MountSignal() {
  useEffect(() => {
    requestAnimationFrame(() => {
      performance.mark("aether:app-mounted");
      postAppMountedToCoworkParent();
    });
  }, []);
  return null;
}
