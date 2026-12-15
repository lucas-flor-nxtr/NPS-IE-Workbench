// Bundles the API server (server/index.ts) into dist-server/index.mjs.
// npm packages stay external: the runtime image installs them with `npm ci --omit=dev`.
import { build } from "esbuild";

await build({
  entryPoints: ["server/index.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  packages: "external",
  outfile: "dist-server/index.mjs",
  logLevel: "warning",
});
console.log("server built: dist-server/index.mjs");
