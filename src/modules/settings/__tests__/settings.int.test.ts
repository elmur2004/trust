import { describe, expect, it } from "vitest";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { buildUser } from "@/test/fixtures/users";
import { deliver, whatsappChannel } from "@/modules/notifications/channels";
import { myPreferences, setPreference } from "@/modules/notifications/inbox";
import { numberingFormats } from "../numbering";
import { getSetting, SETTING_DEFAULTS, updateSettings } from "../service";
import { SETTING_GROUPS } from "../groups";

const ctxFor = (u: { id: string; role: Role }): Ctx => ({ userId: u.id, role: u.role });
const owner = async () => ctxFor(await buildUser(db, { role: "OWNER" }));
const terms = (...p: string[]) => p.map((percent, i) => ({ label: `دفعة ${i + 1}`, percent }));

describe("settings editors", () => {
  it("saves payment terms only when they total 100", async () => {
    const o = await owner();
    await expect(
      updateSettings(db, o, "estimates", { "estimate.defaultPaymentTerms": terms("30", "60") }),
    ).rejects.toThrow(/TERMS_TOTAL/);
    await updateSettings(db, o, "estimates", { "estimate.defaultPaymentTerms": terms("33.33", "33.33", "33.34") });
    expect(await getSetting(db, "estimate.defaultPaymentTerms")).toHaveLength(3);
  });

  it("saves the pings range, the morning window and the PDF layout, refusing reversed ones", async () => {
    const o = await owner();
    await expect(updateSettings(db, o, "attendance", { "attendance.pingsPerDay": { min: 4, max: 2 } })).rejects.toThrow(
      /RANGE_ORDER/,
    );
    await expect(
      updateSettings(db, o, "attendance", { "attendance.morningWindow": { from: "08:00", to: "07:00" } }),
    ).rejects.toThrow(/WINDOW_ORDER/);
    await updateSettings(db, o, "attendance", {
      "attendance.pingsPerDay": { min: 1, max: 3 },
      "attendance.morningWindow": { from: "07:15", to: "08:00" },
      "attendance.nonceTtlSec": 120,
    });
    expect(await getSetting(db, "attendance.pingsPerDay")).toEqual({ min: 1, max: 3 });
    expect(await getSetting(db, "attendance.nonceTtlSec")).toBe(120);
    await updateSettings(db, o, "estimates", { "estimate.defaultPdfVariant": "client-detailed" });
    await expect(updateSettings(db, o, "estimates", { "estimate.defaultPdfVariant": "nope" })).rejects.toThrow();
  });

  it("audits only the keys that actually changed", async () => {
    const o = await owner();
    await updateSettings(db, o, "stores", {
      "inventory.requireReceiptPhoto": true,
      "inventory.requireSignature": false,
    });
    const rows = await db.auditLog.findMany({ where: { action: "settings.change", actorId: o.userId } });
    expect(rows.map((r) => r.entityId)).toEqual(["inventory.requireSignature"]);
  });

  it("every key nothing reads is gone, and every editable key has a default", () => {
    for (const k of ["attendance.graceLateMin", "attendance.requirePasskey", "payroll.daysPerMonth"])
      expect(Object.keys(SETTING_DEFAULTS)).not.toContain(k);
    for (const f of Object.values(SETTING_GROUPS).flat()) expect(Object.keys(SETTING_DEFAULTS)).toContain(f.key);
  });

  it("the notification defaults apply to people with no choice of their own", async () => {
    const o = await owner();
    await updateSettings(db, o, "notifications", { "notifications.defaults": { chat: { inApp: true, push: false } } });
    const eng = ctxFor(await buildUser(db, { role: "SITE_ENGINEER" }));
    const chat = async () => (await myPreferences(eng)).find((p) => p.group === "chat")!;
    expect(await chat()).toMatchObject({ inApp: true, push: false });
    await setPreference(eng, { group: "chat", inApp: true, push: true });
    expect(await chat()).toMatchObject({ push: true });
    // mandatory groups cannot be switched off by a default either
    await expect(
      updateSettings(db, o, "notifications", {
        "notifications.defaults": { approvals: { inApp: false, push: false } },
      }),
    ).rejects.toThrow();
  });

  it("each role only sees the groups it can receive", async () => {
    const groups = async (role: Role) =>
      (await myPreferences(ctxFor(await buildUser(db, { role })))).map((p) => p.group);
    expect(await groups("CLIENT")).toEqual(["reports", "finance", "chat"]);
    expect(await groups("DESIGNER")).not.toContain("custody");
    expect(await groups("STOREKEEPER")).not.toContain("finance");
  });

  it("shows the numbering formats with the last number used", async () => {
    const o = await owner();
    await db.sequence.upsert({
      where: { key: "INVOICE-2026" },
      update: { nextValue: 8 },
      create: { key: "INVOICE-2026", prefix: "INV-2026-", nextValue: 8 },
    });
    const rows = await numberingFormats(o);
    expect(rows.find((r) => r.kind === "invoice")).toMatchObject({ last: "INV-2026-0007" });
    expect(rows.find((r) => r.kind === "client")).toMatchObject({ last: null });
    await expect(numberingFormats(ctxFor(await buildUser(db, { role: "SITE_ENGINEER" })))).rejects.toThrow();
  });
});

describe("notification channels", () => {
  it("WhatsApp is an interface with nothing behind it yet", async () => {
    expect(await whatsappChannel.send("anyone", { title: "تجربة" })).toBe(0);
    expect(await deliver("nobody-subscribed", { title: "تجربة" })).toBe(0);
  });
});
