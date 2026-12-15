// Bundles scripts/import-csv.ts with esbuild and runs it with the given arguments.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const outDir = mkdtempSync(path.join(tmpdir(), "import-csv-"));
const outfile = path.join(outDir, "import-csv.cjs");
try {
  await build({
    entryPoints: [path.resolve("scripts/import-csv.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    outfile,
    logLevel: "warning",
    alias: { "@": path.resolve("src") },
  });
  const run = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], { stdio: "inherit", cwd: process.cwd(), env: { ...process.env, NODE_PATH: path.resolve("node_modules") } });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
