/** Every code these services can throw has its own message: none may fall back to "unexpected error". */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";

const files = [
  "modules/payroll/service.ts",
  "modules/payroll/overtime.ts",
  "modules/employees/service.ts",
  "modules/settings/calendar.ts",
];

describe("payroll, employee and schedule error messages", () => {
  it("has ar and en text for every thrown code", () => {
    const codes = new Set<string>();
    for (const f of files) {
      const src = readFileSync(join(process.cwd(), "src", f), "utf8");
      for (const m of src.matchAll(/(?:Conflict|DomainError)\(\s*"([A-Z_]+)"|message: "([A-Z_]+)"/g))
        codes.add((m[1] ?? m[2])!);
    }
    expect([...codes]).toContain("PAYROLL_PERIOD_OPEN");
    for (const c of codes) {
      expect((ar.errors as Record<string, string>)[c], `ar ${c}`).toBeTruthy();
      expect((en.errors as Record<string, string>)[c], `en ${c}`).toBeTruthy();
    }
  });
});
