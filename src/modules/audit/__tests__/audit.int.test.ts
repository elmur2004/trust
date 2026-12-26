/** The audit viewer: the request's address, Arabic names, one record's history and links to records. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { audit, AUDIT_ACTIONS } from "@/lib/audit";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import { asRequest } from "@/test/next-headers";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { updateUser } from "@/modules/users/service";
import { deleteMilestone, saveMilestone } from "@/modules/finance/milestones";
import { RECORD_TYPES } from "../records";
import { listAudit } from "../repo";

const ctxFor = async (role: Role): Promise<Ctx> => ({ userId: (await buildUser(db, { role })).id, role });

describe("audit log", () => {
  it("records the address of a request-made action and shows it to the owner only", async () => {
    const owner = await ctxFor("OWNER");
    const eng = await buildUser(db, { role: "SITE_ENGINEER" });
    asRequest(null, { "x-forwarded-for": "41.33.10.5, 10.0.0.1" });
    await updateUser(owner, { userId: eng.id, name: "اسم جديد", username: eng.username, phone: null });
    asRequest(null);
    const mine = async (ctx: Ctx) => (await listAudit(ctx, { entityType: "User", entityId: eng.id })).rows[0]!;
    expect((await mine(owner)).ip).toBe("41.33.10.5");
    expect(await mine(await ctxFor("MANAGER"))).not.toHaveProperty("ip");
    // a named record with a page to open
    expect(await mine(owner)).toMatchObject({ entityLabel: eng.username, href: `/settings/users?q=${eng.username}` });
  });

  it("filters by person and by record, and links each kind of record", async () => {
    const owner = await ctxFor("OWNER");
    const client = await db.client.create({
      data: { code: "CL-A-1", name: "عميل السجل", phone: "01000000009", stage: "LEAD" },
    });
    await db.$transaction((tx) =>
      audit(tx, { actorId: owner.userId, action: "client.update", entityType: "Client", entityId: client.id }),
    );
    const { rows, total } = await listAudit(owner, { actorId: owner.userId, entityId: client.id });
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({ entityLabel: "عميل السجل", href: `/clients/${client.id}`, ip: null });
  });

  it("every action group and recorded entity has an Arabic name", () => {
    const groups = [...new Set(AUDIT_ACTIONS.map((a) => a.split(".")[0]!))];
    for (const g of groups) expect(ar.audit.groups, g).toHaveProperty(g);
    for (const e of [
      "EstimateLine",
      "Contractor",
      "ItemCategory",
      "LaborRate",
      "Material",
      "MaterialPrice",
      "Region",
      "Supplier",
      "Unit",
    ])
      expect(ar.audit.entities, e).toHaveProperty(e);
  });

  it("every entity type written by a module has a name in both languages and a record loader", () => {
    const written = new Set<string>();
    const walk = (dir: string): void => {
      for (const f of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, f.name);
        if (f.isDirectory()) {
          if (f.name !== "__tests__") walk(path);
          continue;
        }
        if (!/\.tsx?$/.test(f.name)) continue;
        const src = readFileSync(path, "utf8");
        // an audit row's `entityType: "X"`, and the modules' `log(tx, ctx, action, "X", …)` helpers
        for (const m of src.matchAll(/entityType:\s*"([A-Za-z]+)"|\blog\(\s*tx,\s*ctx,\s*[^,]+,\s*"([A-Za-z]+)"/g))
          written.add((m[1] ?? m[2])!);
      }
    };
    walk(join(process.cwd(), "src", "modules"));
    expect(written.size).toBeGreaterThan(40);
    for (const type of written) {
      expect(ar.audit.entities, type).toHaveProperty(type);
      expect(en.audit.entities, type).toHaveProperty(type);
      if (type !== "Setting") expect(RECORD_TYPES, type).toContain(type);
    }
  });

  it("names and links a payment milestone, also after it was deleted", async () => {
    const acc = await ctxFor("ACCOUNTANT");
    const owner = await ctxFor("OWNER");
    const p = await buildProject(db, {});
    const { milestoneId } = await saveMilestone(acc, { projectId: p.project.id, label: "دفعة التأسيس", amount: "100" });
    const row = async () =>
      (await listAudit(owner, { entityType: "PaymentMilestone", entityId: milestoneId! })).rows[0];
    const expected = { entityLabel: "دفعة التأسيس", href: `/projects/${p.project.id}/finance` };
    expect(await row()).toMatchObject(expected);
    await deleteMilestone(acc, { milestoneId });
    expect(await row()).toMatchObject(expected);
  });
});
