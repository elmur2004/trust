// Stop hook: typecheck before Claude finishes a turn. Blocks once with errors; never loops.
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch {}
if (input.stop_hook_active || !existsSync("node_modules") || !existsSync("tsconfig.json")) process.exit(0);

try {
  execSync("npx tsc --noEmit --pretty false", { stdio: "pipe", timeout: 180000 });
} catch (e) {
  const out = (e.stdout?.toString() || "") + (e.stderr?.toString() || "");
  console.error(`TypeScript errors — fix before finishing:\n${out.split("\n").slice(0, 40).join("\n")}`);
  process.exit(2);
}
process.exit(0);
