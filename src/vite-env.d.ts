/// <reference types="vite/client" />

// 3D model files are registered as Vite assets (`assetsInclude` in
// vite.config.ts), so `import shoeUrl from "@/assets/shoe.glb"` yields the
// file's served URL. These declarations give those imports that type.

declare module "*.glb" {
  const url: string;
  export default url;
}

declare module "*.gltf" {
  const url: string;
  export default url;
}

declare module "*.obj" {
  const url: string;
  export default url;
}

declare module "*.stl" {
  const url: string;
  export default url;
}

// A new id per build and per dev-server edit, from vite-build-id.ts. The
// query cache discards results saved under a different id.
declare module "virtual:aether-build-id" {
  const buildId: string;
  export default buildId;
}

// Microsoft Entra ID sign-in (src/lib/auth-config.ts). See .env.example.
interface ImportMetaEnv {
  readonly VITE_AZURE_AD_CLIENT_ID?: string;
  readonly VITE_AZURE_AD_TENANT_ID?: string;
  readonly VITE_AZURE_AD_REDIRECT_URI?: string;
}
