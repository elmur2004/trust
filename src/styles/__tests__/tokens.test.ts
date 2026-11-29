import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every palette class used in the UI must name a colour defined in globals.css (an unknown one renders nothing). */
const ROOT = join(__dirname, "..", "..");
const css = readFileSync(join(ROOT, "styles", "globals.css"), "utf8");
const defined = new Set([...css.matchAll(/--color-([a-z]+-\d+)\s*:/g)].map((m) => m[1]));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "generated" || f === "__tests__" ? [] : files(p);
    return /\.(tsx|ts)$/.test(f) ? [p] : [];
  });
}

describe("design tokens", () => {
  it("uses only defined palette steps", () => {
    const bad: string[] = [];
    const re =
      /\b(?:bg|text|border|ring|outline|fill|stroke|from|to|via|divide|placeholder|decoration|accent|caret)-((?:ink|gold|success|danger|warning|info)-\d+)\b/g;
    for (const f of files(ROOT))
      for (const m of readFileSync(f, "utf8").matchAll(re))
        if (!defined.has(m[1]!)) bad.push(`${f.slice(ROOT.length + 1)}: ${m[0]}`);
    expect(bad).toEqual([]);
  });
});
