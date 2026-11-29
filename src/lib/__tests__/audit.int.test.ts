import { describe, expect, it } from "vitest";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";

describe("audit()", () => {
  it("is written inside the caller's transaction and rolls back with it", async () => {
    const entityId = `rollback-${Date.now()}`;
    await expect(
      db.$transaction(async (tx) => {
        await audit(tx, { actorId: null, action: "user.create", entityType: "User", entityId });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.auditLog.count({ where: { entityId } })).toBe(0);
  });

  it("redacts secrets in before/after", async () => {
    const entityId = `redact-${Date.now()}`;
    await db.$transaction((tx) =>
      audit(tx, {
        actorId: null,
        action: "user.password.reset",
        entityType: "User",
        entityId,
        after: { password: "x", n: 1 },
      }),
    );
    const row = await db.auditLog.findFirstOrThrow({ where: { entityId } });
    expect(row.after).toEqual({ password: "[redacted]", n: 1 });
  });
});
