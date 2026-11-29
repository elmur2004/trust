import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Authz sweep (phase 9): every route handler authenticates (require*Ctx / requirePermission / requireShell) before
 * anything else, and every server action goes through defineAction (which requires a session). The allowlist is the
 * public surface: health and the auth handler. Comments are stripped first, so a guard named in a comment never
 * counts; every file with a "use server" directive is checked, whatever its name.
 */
const ROOT = join(__dirname, "..", "..", "..");
const ALLOW = new Set(["app/api/health/route.ts", "app/api/auth/[...all]/route.ts"]);
/** Public by design: the language switch on the sign-in page (it only sets a cookie; signed in, it saves the choice). */
const PUBLIC_ACTIONS = new Set(["modules/users/actions.ts: setLocaleAction"]);
const GUARD = /\b(?:require(?:Field)?Ctx|requirePermission|requirePortalCtx|requireShell)\(/;
const METHODS = /export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE|HEAD)\b/g;

function walk(dir: string, pick: (f: string) => boolean): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory())
      return f === "generated" || f === "node_modules" || f === "__tests__" ? [] : walk(p, pick);
    return pick(f) ? [p] : [];
  });
}
const rel = (p: string) => relative(ROOT, p).replaceAll("\\", "/");
/** Removes block and line comments (string contents are kept; a "//" inside a string is rare enough here). */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
const isServerActionFile = (src: string) => /^\s*["']use server["'];?/.test(code(src));

describe("route and action guards", () => {
  it("every route handler authenticates", () => {
    const routes = walk(join(ROOT, "app"), (f) => f === "route.ts");
    expect(routes.length).toBeGreaterThan(30); // the sweep really sees the handlers
    const missing = routes
      .filter((p) => !ALLOW.has(rel(p)))
      .filter((p) => {
        const src = code(readFileSync(p, "utf8"));
        return [...src.matchAll(METHODS)].length > 0 && !GUARD.test(src);
      });
    expect(missing.map(rel)).toEqual([]);
  });

  it("every exported server action is wrapped by defineAction", () => {
    const bad: string[] = [];
    const files = walk(ROOT, (f) => /\.(ts|tsx)$/.test(f)).filter((p) => isServerActionFile(readFileSync(p, "utf8")));
    expect(files.length).toBeGreaterThan(15);
    for (const p of files) {
      const raw = readFileSync(p, "utf8");
      const src = code(raw);
      // re-exports would hide what is exported
      if (/export\s*\{/.test(src) || /export\s+\*/.test(src)) bad.push(`${rel(p)}: re-export`);
      // local helpers that wrap defineAction, e.g. `const wrap = (…) => defineAction(…)`
      const wrappers = [...src.matchAll(/const (\w+) = [^;]*?defineAction/gs)].map((w) => w[1]!);
      for (const m of src.matchAll(/export\s+(?:const|let|var|async\s+function|function)\s+(\w+)\s*(=?)\s*([^\n]*)/g)) {
        const [, name, eq, rest] = m;
        const call = rest!.trim().match(/^(\w+)\(/)?.[1];
        if (eq && call && (call === "defineAction" || wrappers.includes(call))) continue;
        if (PUBLIC_ACTIONS.has(`${rel(p)}: ${name}`)) continue;
        bad.push(`${rel(p)}: ${name}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("no inline server functions outside action files (they would skip the action wrapper)", () => {
    const inline = walk(ROOT, (f) => /\.(ts|tsx)$/.test(f)).filter((p) => {
      const src = code(readFileSync(p, "utf8"));
      return !isServerActionFile(src) && /["']use server["']/.test(src);
    });
    expect(inline.map(rel)).toEqual([]);
  });
});
