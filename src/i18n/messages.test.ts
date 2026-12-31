import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, auditKey } from "@/lib/audit";
import { ROLES } from "@/lib/auth/permissions";
import ar from "./messages/ar.json";
import en from "./messages/en.json";

type Tree = { [k: string]: string | Tree };

const flatten = (t: Tree, prefix = ""): Record<string, string> =>
  Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});

const arFlat = flatten(ar as Tree);
const enFlat = flatten(en as Tree);

describe("i18n messages", () => {
  it("ar and en have exactly the same keys", () => {
    expect(Object.keys(enFlat).sort()).toEqual(Object.keys(arFlat).sort());
  });

  it("no empty strings", () => {
    for (const [k, v] of Object.entries({ ...arFlat, ...enFlat })) expect(v.trim(), k).not.toBe("");
  });

  it("Arabic copy is actually Arabic (except brand words and shortcuts)", () => {
    const latinOk = new Set(["app.name", "shell.switchToEnglish", "auth.identifierHint"]);
    for (const [k, v] of Object.entries(arFlat)) {
      if (!latinOk.has(k)) expect(/[؀-ۿ]/.test(v), k).toBe(true);
    }
  });

  it("placeholders match between locales", () => {
    // each name once: Arabic repeats {n} in every plural form
    const ph = (s: string) => [...new Set(s.match(/\{\w+\}|<\w+>/g) ?? [])].sort();
    for (const k of Object.keys(arFlat)) expect(ph(arFlat[k]!), k).toEqual(ph(enFlat[k]!));
  });

  it("every role and audit action has a label", () => {
    for (const r of ROLES) expect(arFlat[`roles.${r}`], r).toBeTruthy();
    for (const a of AUDIT_ACTIONS) expect(arFlat[`audit.actions.${auditKey(a)}`], a).toBeTruthy();
  });

  it("uses glossary terms", () => {
    expect(arFlat["nav.estimates"]).toBe("المقايسات");
    expect(arFlat["nav.custody"]).toBe("العهد");
    expect(arFlat["field.today.checkIn"]).toBe("تشيك إن");
    expect(arFlat["roles.SITE_ENGINEER"]).toBe("المهندس المنفذ");
  });
});
