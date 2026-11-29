// Bundles the field service worker (src/field/sw.ts) into public/sw.js with the Serwist runtime.
// Next 16 builds with Turbopack, so @serwist/next's webpack plugin does not run; this keeps the SW explicit.
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/field/sw.ts"],
  outfile: "public/sw.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2020",
  minify: !process.argv.includes("--dev"),
  define: { __SW_VERSION__: JSON.stringify(String(Date.now())) },
  logLevel: "info",
});
