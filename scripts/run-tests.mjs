// Runs every tests/*.test.ts: bundles each with esbuild (resolves the
// extension-less TypeScript imports) and executes it with Node. Exits non-zero
// when any test file fails.
import { build } from "esbuild";
import { readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const testsDir = path.resolve("tests");
const files = readdirSync(testsDir).filter((f) => f.endsWith(".test.ts")).sort();
const outDir = mkdtempSync(path.join(tmpdir(), "app-tests-"));
let failed = 0;

try {
  for (const file of files) {
    const outfile = path.join(outDir, file.replace(/\.ts$/, ".cjs"));
    await build({
      entryPoints: [path.join(testsDir, file)],
      bundle: true,
      platform: "node",
      format: "cjs",
      outfile,
      logLevel: "warning",
      alias: { "@": path.resolve("src") },
    });
    console.log("\n▶", file);
    const run = spawnSync(process.execPath, [outfile], { stdio: "inherit" });
    if (run.status !== 0) failed += 1;
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

console.log(`\n${files.length - failed}/${files.length} test file(s) passed.`);
process.exit(failed ? 1 : 0);
