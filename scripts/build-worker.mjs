// Bundles the pg-boss worker into dist/worker/index.mjs (ESM, Node 22), plus the one-off production bootstrap
// (dist/worker/bootstrap.mjs: reference data + first owner; docs/runbook.md).
// - resolves the `@/` tsconfig paths (tsc does not), keeps npm packages external (installed in the image);
// - shims `server-only` (it throws outside React Server Components);
// - `--dev`: rebuild on change and restart the worker process.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const dev = process.argv.includes("--dev");
const root = fileURLToPath(new URL("..", import.meta.url));

/** @type {import("esbuild").BuildOptions} */
const options = {
  absWorkingDir: root,
  entryPoints: { index: "src/worker/index.ts", bootstrap: "scripts/ops/bootstrap.ts" },
  outdir: "dist/worker",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  packages: "external",
  tsconfig: "tsconfig.json",
  // PDF templates are React components rendered to static HTML in the worker (Next keeps tsconfig jsx "preserve")
  jsx: "automatic",
  alias: { "server-only": "./src/test/shims/server-only.ts" },
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  logLevel: "info",
};

if (!dev) {
  await esbuild.build(options);
} else {
  let child = null;
  const restart = () => {
    if (child) child.kill("SIGTERM");
    child = spawn(process.execPath, ["--enable-source-maps", "dist/worker/index.mjs"], { cwd: root, stdio: "inherit" });
  };
  const ctx = await esbuild.context({
    ...options,
    plugins: [{ name: "restart", setup: (b) => b.onEnd((r) => r.errors.length === 0 && restart()) }],
  });
  await ctx.watch();
  const stop = () => {
    child?.kill("SIGTERM");
    void ctx.dispose().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
