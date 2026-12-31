/**
 * Every text the code asks for exists. A missing key shows its own name to the person ("supplierBills.void") and only
 * on the screen that uses it, so nothing else notices when copy is renamed.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ar from "./messages/ar.json";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ["generated", "__tests__", "node_modules"].includes(e.name) ? [] : files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });

const textOf = (key: string): string | undefined => {
  let at: unknown = ar;
  for (const part of key.split(".")) {
    if (typeof at !== "object" || at === null || !(part in at)) return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return typeof at === "string" ? at : undefined;
};
const has = (key: string) => textOf(key) !== undefined;

const BOUND = /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)")?\s*\)/g;
/** `w = useTranslations(credit ? "a" : "b")`: the key has to be in both. */
const PICKED = /(?:const|let)\s+(\w+)\s*=\s*useTranslations\(\s*[^"()]+\?\s*"([^"]+)"\s*:\s*"([^"]+)"\s*\)/g;
/** `[t, tc] = await Promise.all([getTranslations("a"), getTranslations("b")])` and other shapes: any namespace of the file. */
const ANY = /(?:useTranslations|getTranslations|titleFrom)\(\s*"([^"]*)"/g;

export function missingKeys(source: string): string[] {
  const spaces = new Map<string, Set<string>>();
  for (const [, name, ns] of source.matchAll(BOUND)) spaces.set(name!, (spaces.get(name!) ?? new Set()).add(ns ?? ""));
  const all = [...new Set([...source.matchAll(ANY)].map((m) => m[1]!))];
  const missing: string[] = [];
  for (const [name, own] of spaces) {
    const call = new RegExp(`(?<![\\w.$])${name}(?:\\.(?:rich|markup|raw))?\\(\\s*"([^"]+)"`, "g");
    for (const [, key] of source.matchAll(call))
      if (![...own, ...all].some((ns) => has(ns ? `${ns}.${key}` : key!))) missing.push(`${[...own].join("|")}.${key}`);
  }
  for (const [, name, a, b] of source.matchAll(PICKED))
    for (const [, key] of source.matchAll(new RegExp(`(?<![\\w.$])${name}(?:\\.rich)?\\(\\s*"([^"]+)"`, "g")))
      for (const ns of [a, b]) if (!has(`${ns}.${key}`)) missing.push(`${ns}.${key}`);
  for (const [, ns, key] of source.matchAll(/titleFrom\(\s*"([^"]*)",\s*"([^"]*)"/g))
    if (!has(`${ns}.${key}`)) missing.push(`${ns}.${key}`);
  return missing;
}

/**
 * What `t.rich` is given and what its text asks for. A function fills a tag (`<total></total>`); given for a plain
 * `{total}`, it shows nothing at all: the sentence ends before its figure.
 */
export function lostParts(source: string): string[] {
  const spaces = new Map<string, string[]>();
  for (const [, name, ns] of source.matchAll(BOUND)) spaces.set(name!, [...(spaces.get(name!) ?? []), ns ?? ""]);
  const lost = new Set<string>();
  for (const m of source.matchAll(/(?<![\w.$])(\w+)\.rich\(/g)) {
    let end = m.index + m[0].length;
    for (let depth = 1; depth && end < source.length; end++) {
      if (source[end] === "(") depth++;
      else if (source[end] === ")") depth--;
    }
    const call = source.slice(m.index + m[0].length, end);
    const given = [...call.matchAll(/(\w+):\s*\([^()]*\)\s*=>/g)].map((x) => x[1]!);
    for (const [, key] of call.split("{", 1)[0]!.matchAll(/"([^"]+)"/g))
      for (const ns of spaces.get(m[1]!) ?? []) {
        const text = textOf(ns ? `${ns}.${key}` : key!);
        if (text === undefined) continue;
        for (const part of given) if (!text.includes(`<${part}>`)) lost.add(`${ns}.${key}: ${part}`);
        for (const [, tag] of text.matchAll(/<(\w+)>/g))
          if (!new RegExp(`\\b${tag}\\b`).test(call)) lost.add(`${ns}.${key}: ${tag}`);
      }
  }
  return [...lost];
}

describe("copy the code uses", () => {
  it("finds a key that does not exist", () => {
    expect(missingKeys('const t = useTranslations("nav"); t("dashboard"); t("nowhere");')).toEqual(["nav.nowhere"]);
    const picked = 'const w = useTranslations(credit ? "supplierBills.creditNote" : "nav"); w("one");';
    expect(missingKeys(picked)).toEqual(["nav.one"]);
  });

  it("finds a part its text has no place for, and a place nobody fills", () => {
    const call = (args: string) => `const t = useTranslations("payroll"); t.rich("windowEnds", ${args});`;
    expect(lostParts(call("{ date, b: (c) => <bdi>{c}</bdi> }"))).toEqual([]);
    expect(lostParts(call("{ date: () => <b>1</b>, b: (c) => c }"))).toEqual(["payroll.windowEnds: date"]);
    expect(lostParts(call("{ date }"))).toEqual(["payroll.windowEnds: b"]);
  });

  it("every rich text shows all it is given", () => {
    const root = path.join(process.cwd(), "src");
    expect(files(root).flatMap((f) => lostParts(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("every literal key is in the messages", () => {
    const root = path.join(process.cwd(), "src");
    const found = files(root).flatMap((f) =>
      missingKeys(readFileSync(f, "utf8")).map((k) => `${path.relative(root, f).replaceAll("\\", "/")}: ${k}`),
    );
    expect(found).toEqual([]);
  });
});
