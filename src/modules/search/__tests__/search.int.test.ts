/** Ctrl+K: every source by permission, and every link of every kind opens a page that exists. */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { canOpenPath } from "@/lib/auth/routing";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { buildUser } from "@/test/fixtures/users";
import { normalizeArabic } from "@/lib/arabic";
import { quickActions } from "../actions-list";
import { globalSearch } from "../repo";

const APP = join(process.cwd(), "src/app");

/** True when some page file of the app answers this path (route groups skipped, `[x]` matches any segment). */
function hasPage(path: string): boolean {
  const walk = (dir: string, parts: string[]): boolean => {
    const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
    for (const e of entries.filter((x) => x.name.startsWith("("))) if (walk(join(dir, e.name), parts)) return true;
    const [head, ...rest] = parts;
    if (head === undefined) return existsSync(join(dir, "page.tsx"));
    return entries.some((e) => (e.name === head || e.name.startsWith("[")) && walk(join(dir, e.name), rest));
  };
  return walk(APP, path.split("?")[0]!.split("/").filter(Boolean));
}

const ctxFor = async (role: Role): Promise<Ctx> => ({ userId: (await buildUser(db, { role })).id, role });
const KINDS = ["client", "project", "estimate", "quotation", "item", "material", "supplier", "employee"];

describe("global search", () => {
  let owner: Ctx;
  beforeAll(async () => {
    owner = await ctxFor("OWNER");
    const region = await db.region.create({ data: { nameAr: "منطقة البحث" } });
    const unit = await db.unit.create({ data: { code: "zz", nameAr: "وحدة بحث", nameEn: "u" } });
    const category = await db.itemCategory.create({ data: { nameAr: "فئة البحث" } });
    const client = await db.client.create({
      data: { code: "CL-S-1", name: "زيزفون العميل", phone: "01000000001", stage: "LEAD" },
    });
    await db.project.create({
      data: { code: "PRJ-S-1", name: "زيزفون المشروع", clientId: client.id, regionId: region.id },
    });
    await db.estimate.create({
      data: { number: "EST-S-1", title: "زيزفون المقايسة", clientId: client.id, createdById: owner.userId },
    });
    await db.quotation.create({ data: { number: "QUO-S-1", clientId: client.id, createdById: owner.userId } });
    await db.catalogItem.create({
      data: {
        nameAr: "زيزفون البند",
        searchKey: normalizeArabic("زيزفون البند"),
        categoryId: category.id,
        unitId: unit.id,
      },
    });
    await db.material.create({
      data: { nameAr: "زيزفون الخامة", searchKey: normalizeArabic("زيزفون الخامة"), baseUnitId: unit.id },
    });
    await db.supplier.create({ data: { name: "زيزفون المورد", searchKey: normalizeArabic("زيزفون المورد") } });
    await db.employee.create({ data: { code: "E-S-1", fullName: "زيزفون الموظف", hireDate: new Date() } });
  });

  it("finds every kind for the owner, each on a page that exists", async () => {
    const hits = await globalSearch(owner, "زيزفون");
    expect([...new Set(hits.map((h) => h.kind))].sort()).toEqual([...KINDS].sort());
    for (const h of hits) expect(hasPage(h.href), h.href).toBe(true);
    expect(hits.find((h) => h.kind === "quotation")?.sub).toBe("QUO-S-1");
  });

  it("shows each role only what it can open", async () => {
    const kinds = async (role: Role) =>
      [...new Set((await globalSearch(await ctxFor(role), "زيزفون")).map((h) => h.kind))].sort();
    const accountant = await kinds("ACCOUNTANT");
    expect(accountant).toContain("employee");
    expect(await kinds("STOREKEEPER")).toEqual([]);
    expect(await kinds("SITE_ENGINEER")).toEqual([]);
    expect(await kinds("CLIENT")).toEqual([]);
  });

  it("every quick action opens a real page and is offered only to who may do it", () => {
    for (const role of ["OWNER", "MANAGER", "ACCOUNTANT"] as const) {
      for (const a of quickActions(role)) {
        expect(hasPage(a.href), a.href).toBe(true);
        expect(canOpenPath(role, a.href.split("?")[0]!), a.key).toBe(true);
      }
    }
    expect(quickActions("OWNER").map((a) => a.key)).toEqual(["client", "estimate", "quotation", "project", "payment"]);
    expect(quickActions("ACCOUNTANT").map((a) => a.key)).toEqual(["quotation", "payment"]);
    expect(quickActions("STOREKEEPER")).toEqual([]);
    expect(quickActions("CLIENT")).toEqual([]);
  });
});
