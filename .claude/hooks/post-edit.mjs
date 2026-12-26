// PostToolUse: format + lint the edited file; validate Prisma schema when it changes.
// Exit 2 sends lint errors back to Claude so it fixes them. No-ops until dependencies are installed.
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {}
const file = String(input?.tool_input?.file_path ?? "");
if (!file || !existsSync("node_modules")) process.exit(0);
// a file outside this project (a temporary worktree, a script) is formatted and linted where it lives
const inside = relative(process.cwd(), resolve(file));
if (inside.startsWith("..") || isAbsolute(inside)) process.exit(0);

const run = (cmd) => {
  try {
    execSync(cmd, { stdio: "pipe" });
    return null;
  } catch (e) {
    return (e.stdout?.toString() || "") + (e.stderr?.toString() || "");
  }
};

if (/\.(ts|tsx|js|mjs|json|css|md)$/.test(file)) run(`npx prettier --write "${file}"`);

if (/\.(ts|tsx)$/.test(file) && !file.includes("/src/generated/")) {
  const out = run(`npx eslint --max-warnings=0 "${file}"`);
  if (out) {
    console.error(`ESLint problems in ${file}:\n${out.slice(0, 4000)}`);
    process.exit(2);
  }
}

if (file.endsWith("schema.prisma")) {
  run("npx prisma format");
  const out = run("npx prisma validate");
  if (out && /error/i.test(out)) {
    console.error(`prisma validate failed:\n${out.slice(0, 4000)}`);
    process.exit(2);
  }
}
process.exit(0);
