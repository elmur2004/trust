// PreToolUse guard: blocks edits to applied migrations, env files and generated code.
// Exit code 2 = block; stderr is shown to Claude.
import { readFileSync } from "node:fs";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch {}
const p = String(input?.tool_input?.file_path ?? "").replaceAll("\\", "/");

const rules = [
  { test: /\/prisma\/migrations\/\d+_[^/]+\/migration\.sql$/, msg: "Applied migrations are immutable. Create a new migration instead (see the prisma-migration skill)." },
  { test: /\/\.env(\.[a-z]+)?$/, allow: /\.env\.example$/, msg: "Do not edit .env files. Update .env.example and tell the user what to set." },
  { test: /\/src\/generated\//, msg: "src/generated is produced by `prisma generate`. Edit prisma/schema.prisma instead." },
];

for (const r of rules) {
  if (r.test.test(p) && !(r.allow && r.allow.test(p))) {
    // allow creating a brand-new migration file (create-only flow) when it does not exist yet
    if (r.msg.startsWith("Applied migrations")) {
      try { readFileSync(p); } catch { process.exit(0); }
    }
    console.error(`Blocked: ${r.msg} (${p})`);
    process.exit(2);
  }
}
process.exit(0);
