/**
 * Phase 9 acceptance (docs/modules/11-dashboards-notifications-settings.md, docs/plans/phase-9.md): dashboards agree
 * with the ledgers (Cairo months), inbox counts are exact past any list limit, notification preferences, settings
 * permissions and the frozen payroll month, the audit log (payloads owner-only) and search scoping.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { inboxCounts, listInbox } from "@/modules/approvals/repo";
import { auditFacets, listAudit } from "@/modules/audit/repo";
import { createManualInvoice, recordPayment } from "@/modules/finance/payments";
import { issueInvoice } from "@/modules/finance/service";
import { markRead, myNotifications, myPreferences, setPreference } from "@/modules/notifications/inbox";
import { DEFAULT_POLICY_RULES } from "@/modules/payroll/policy";
import {
  accountantReview,
  computeRun,
  createRun,
  managerReview,
  ownerApprove,
  savePolicy,
} from "@/modules/payroll/service";
import { recordContractorPayment } from "@/modules/projects/contractors";
import { globalSearch } from "@/modules/search/repo";
import { setActive } from "@/modules/users/service";
import { addHoliday, removeHoliday } from "@/modules/settings/calendar";
import { getSetting, updateSettings } from "@/modules/settings/service";
import { accountantBoard, managerBoard, ownerBoard } from "../repo";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code, details: x.body.details };
  }
};

describe("phase 9: dashboards, inbox, notifications, settings, audit, search (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let acc: Ctx;
  let eng: Ctx;
  let client: Ctx;
  let projectId: string;
  let otherProjectId: string;
  let clientId: string;
  const today = todayCairo();
  const monthStart = `${today.slice(0, 7)}-01`;

  beforeAll(async () => {
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    const engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const cu = await buildUser(db, { role: "CLIENT" });
    const p = await buildProject(db, {
      members: [
        { userId: engId, role: "SITE_ENGINEER" },
        { userId: cu.id, role: "CLIENT" },
      ],
    });
    projectId = p.project.id;
    clientId = p.client.id;
    await db.project.update({ where: { id: projectId }, data: { name: "فيلا الشروق" } });
    const other = await buildProject(db);
    otherProjectId = other.project.id;
    await db.project.update({ where: { id: otherProjectId }, data: { name: "فيلا التجمع" } });
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    client = { userId: cu.id, role: "CLIENT", clientId, projectIds: [projectId] };
  });

  const cost = (amount: string, at: Date, pid = projectId) =>
    db.projectCostEntry.create({
      data: { projectId: pid, source: "OTHER", sourceId: `t_${randomUUID()}`, amount, occurredAt: at, note: "test" },
    });

  it("owner board: position, receivables and this month's collected/spent match the ledgers (Cairo months)", async () => {
    const inv = await createManualInvoice(acc, {
      projectId,
      lines: [{ description: "دفعة تحت الحساب", qty: "1", unitPrice: "10000" }],
    });
    await issueInvoice(acc, { invoiceId: inv.invoiceId, issueDate: monthStart, dueDate: addDays(today, 5) });
    await recordPayment(acc, {
      clientId,
      amount: "4000",
      method: "CASH",
      receivedAt: monthStart,
      clientMutationId: randomUUID(),
    });
    // 00:30 Cairo on the 1st is still the previous day in UTC: it belongs to this month
    await cost("1500.00", cairoTimeToUtc(monthStart, "00:30"));
    // 23:30 Cairo on the last day of the previous month belongs to the previous month
    await cost("700.00", cairoTimeToUtc(addDays(monthStart, -1), "23:30"));

    const b = await ownerBoard(owner);
    expect(b.kpis.collectedThisMonth).toBe("4000.00");
    expect(b.kpis.spentThisMonth).toBe("1500.00");
    expect(b.series.at(-1)).toEqual({ month: today.slice(0, 7), collected: "4000.00", spent: "1500.00" });
    expect(b.series.at(-2)!.spent).toBe("700.00");
    expect(b.series).toHaveLength(12);
    expect(b.hero.position).toBe("1800.00"); // 4000 − (1500 + 700)
    expect(b.hero.monthDelta).toBe("2500.00");
    expect(b.kpis.receivables).toBe("6000.00");
    expect(b.kpis.activeProjects).toBe(2);
    expect(b.risk.find((r) => r.id === projectId)?.reasons ?? []).not.toContain("NEGATIVE_POSITION");
    // "silent" is today's open SILENT_SITE exception (raised at 07:35 on working days), not a missing status at 06:00
    expect(b.risk.find((r) => r.id === projectId)?.reasons ?? []).not.toContain("SILENT_SITE");
    const emp = await db.employee.create({
      data: {
        userId: eng.userId,
        code: `EMP-D-${randomUUID().slice(0, 6)}`,
        fullName: "مهندس",
        hireDate: new Date("2026-01-01"),
      },
    });
    await db.attendanceException.create({
      data: {
        employeeId: emp.id,
        projectId,
        workDate: asDbDate(today),
        kind: "SILENT_SITE",
        dedupeKey: `SILENT_SITE:${projectId}:${today}:${emp.id}`,
      },
    });
    expect((await ownerBoard(owner)).risk.find((r) => r.id === projectId)!.reasons).toContain("SILENT_SITE");

    await cost("5000.00", new Date());
    const after = await ownerBoard(owner);
    const neg = after.risk.find((r) => r.id === projectId)!;
    expect(neg.position).toBe("-3200.00");
    expect(neg.reasons).toContain("NEGATIVE_POSITION");
    // the same tolerance as the lock engine: −3200 within a 5000 tolerance is not flagged
    await updateSettings(db, acc, "finance", { "finance.lock.negativeTolerance": "5000" });
    expect((await ownerBoard(owner)).risk.find((r) => r.id === projectId)!.reasons).not.toContain("NEGATIVE_POSITION");
    await updateSettings(db, acc, "finance", { "finance.lock.negativeTolerance": "0" });

    const a = await accountantBoard(acc);
    expect(a.due.map((d) => d.id)).toContain(inv.invoiceId);
    expect(a.dueTotal).toBe("6000.00");
    expect(a.overdue).toEqual({ count: 0, open: "0.00", rows: [] });
    // every invoice due this week is listed and totalled
    for (let k = 0; k < 11; k++) {
      const x = await createManualInvoice(acc, {
        projectId: otherProjectId,
        lines: [{ description: `دفعة ${k}`, qty: "1", unitPrice: "100" }],
      });
      await issueInvoice(acc, { invoiceId: x.invoiceId, issueDate: today, dueDate: addDays(today, 1) });
    }
    const a2 = await accountantBoard(acc);
    expect(a2.due).toHaveLength(12);
    expect(a2.dueCount).toBe(12);
    expect(a2.dueTotal).toBe("7100.00");

    // each board by its own permission: the manager gets neither the owner's nor the accountant's board
    expect((await status(ownerBoard(manager))).status).toBe(403);
    expect((await status(accountantBoard(manager))).status).toBe(403);
    expect((await status(managerBoard(acc))).status).toBe(403);
    expect((await status(ownerBoard(eng))).status).toBe(403);
    expect((await status(accountantBoard(eng))).status).toBe(403);
    expect((await status(managerBoard(client))).status).toBe(403);
  });

  it("inbox counts are exact past the 200-row list limit and follow the current step's role", async () => {
    const reqs = Array.from({ length: 210 }, (_, k) => ({
      id: `ar_${randomUUID()}`,
      subjectType: "PURCHASE_REQUEST" as const,
      subjectId: `pr_${randomUUID()}`,
      summary: `طلب شراء ${k}`,
      requestedById: eng.userId,
      currentStep: k < 205 ? 1 : 2,
    }));
    await db.approvalRequest.createMany({ data: reqs });
    await db.approvalStep.createMany({
      data: reqs.flatMap((r, k): Prisma.ApprovalStepCreateManyInput[] =>
        k < 205
          ? [{ requestId: r.id, stepNo: 1, requiredRole: "MANAGER" as const }]
          : [
              { requestId: r.id, stepNo: 1, requiredRole: "MANAGER" as const, decision: "APPROVED" as const },
              { requestId: r.id, stepNo: 2, requiredRole: "OWNER" as const },
            ],
      ),
    });
    expect((await inboxCounts(manager)).PURCHASE_REQUEST).toBe(205);
    expect((await inboxCounts(owner)).PURCHASE_REQUEST).toBe(210);
    expect(await inboxCounts(eng)).toEqual({});
    expect((await listInbox(manager)).length).toBe(50); // the list is paged; the count is not
    expect((await listInbox(manager, { page: 5 })).length).toBe(5);
    const m = await managerBoard(manager);
    expect(m.waiting.find((w) => w.key === "purchases")?.count).toBe(205);
    expect(m.today.sites.map((s) => s.id)).toEqual(expect.arrayContaining([projectId, otherProjectId]));
  });

  it("notifications: mandatory groups stay on; a muted group leaves the bell; users read only their own rows", async () => {
    const prefs = await myPreferences(eng);
    expect(prefs.find((p) => p.group === "approvals")).toMatchObject({ mandatory: true, inApp: true, push: true });
    const r = await status(setPreference(eng, { group: "approvals", inApp: true, push: false }));
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.details)).toContain("NOTIFICATION_MANDATORY");

    const [mine, muted, theirs] = await Promise.all([
      db.notification.create({ data: { userId: eng.userId, type: "approval.requested", title: "موافقة مطلوبة" } }),
      db.notification.create({ data: { userId: eng.userId, type: "chat.message", title: "رسالة جديدة" } }),
      db.notification.create({ data: { userId: manager.userId, type: "approval.requested", title: "للمدير" } }),
    ]);
    expect((await myNotifications(eng)).items.map((i) => i.id)).toEqual(expect.arrayContaining([mine.id, muted.id]));
    await setPreference(eng, { group: "chat", inApp: false, push: false });
    const bell = await myNotifications(eng);
    expect(bell.items.map((i) => i.id)).toContain(mine.id);
    expect(bell.items.map((i) => i.id)).not.toContain(muted.id);
    expect(bell.unread).toBe(1);

    // a deactivated account's phones are switched off
    const sub = await db.pushSubscription.create({
      data: { userId: eng.userId, endpoint: `https://push.example/${randomUUID()}`, p256dh: "k", auth: "a" },
    });
    await setActive(owner, { userId: eng.userId, active: false, reason: "ترك العمل" });
    expect((await db.pushSubscription.findUniqueOrThrow({ where: { id: sub.id } })).disabledAt).not.toBeNull();
    await setActive(owner, { userId: eng.userId, active: true, reason: "رجع" });

    // someone else's id is ignored
    expect((await markRead(eng, { ids: [theirs.id, mine.id] })).marked).toBe(1);
    expect((await db.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
    expect((await myNotifications(eng)).unread).toBe(0);
  });

  it("settings: money keys need settings.money, bounds are enforced, every change is audited", async () => {
    // a manager edits attendance but not the supervision % (a money key)
    expect(
      (await status(updateSettings(db, manager, "estimates", { "estimate.defaultSupervisionPct": "12" }))).status,
    ).toBe(403);
    expect((await status(updateSettings(db, manager, "finance", { "finance.lock.overdueDays": 5 }))).status).toBe(403);
    expect((await status(updateSettings(db, acc, "attendance", { "attendance.pingOkMin": 12 }))).status).toBe(403);
    await updateSettings(db, manager, "attendance", { "attendance.pingOkMin": 12 });
    expect(await getSetting(db, "attendance.pingOkMin")).toBe(12);
    await updateSettings(db, acc, "estimates", { "estimate.defaultSupervisionPct": "12.5" });
    expect(await getSetting(db, "estimate.defaultSupervisionPct")).toBe("12.5");
    // unknown keys and bad formats are refused before anything is written
    expect((await status(updateSettings(db, owner, "attendance", { "attendance.bogus": 1 }))).status).toBe(422);
    expect(
      (await status(updateSettings(db, owner, "estimates", { "estimate.defaultSupervisionPct": "1e3" }))).status,
    ).toBe(422);
    expect((await status(updateSettings(db, client, "attendance", {}))).status).toBe(403);
    expect((await status(updateSettings(db, eng, "company", {}))).status).toBe(403);
    expect(
      (await status(updateSettings(db, manager, "attendance", { "custody.requireReceiptPhoto": false }))).status,
    ).toBe(403);
    expect((await status(updateSettings(db, manager, "attendance", { "attendance.travelCapMin": 300 }))).status).toBe(
      403,
    );
    const log = await db.auditLog.findMany({ where: { action: "settings.change", entityType: "Setting" } });
    expect(log.map((l) => l.entityId)).toEqual(
      expect.arrayContaining(["attendance.pingOkMin", "estimate.defaultSupervisionPct"]),
    );
  });

  it("calendar: a holiday inside an approved payroll month is refused; elsewhere it is added once", async () => {
    expect((await status(addHoliday(eng, { date: "2001-03-10", name: "إجازة" }))).status).toBe(403);
    if (!(await db.policyVersion.count()))
      await savePolicy(owner, { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES, note: "لائحة الاختبار" });
    // an owner-approved March 2001 (no employees: the chain still runs; the DB refuses a run born approved)
    const { runId } = await createRun(acc, { year: 2001, month: 3 });
    await computeRun(acc, { runId });
    await accountantReview(acc, { runId });
    await managerReview(manager, { runId });
    await ownerApprove(owner, { runId });
    const frozen = await status(addHoliday(manager, { date: "2001-03-10", name: "إجازة طارئة" }));
    expect(frozen.status).toBe(423);
    const ok = await addHoliday(manager, { date: "2001-04-10", name: "إجازة طارئة" });
    expect((await status(addHoliday(manager, { date: "2001-04-10", name: "مكررة" }))).code).toBe("HOLIDAY_EXISTS");
    await removeHoliday(manager, { holidayId: ok.holidayId });
    expect(await db.holiday.count({ where: { date: new Date("2001-04-10T00:00:00Z") } })).toBe(0);
  });

  it("audit: filters by action prefix and Cairo day; payloads only for the owner; facets list actors", async () => {
    expect((await status(listAudit(acc, {}))).status).toBe(403);
    const forOwner = await listAudit(owner, { action: "settings" });
    expect(forOwner.total).toBeGreaterThan(0);
    expect(forOwner.rows.every((r) => r.action.startsWith("settings"))).toBe(true);
    expect(forOwner.rows[0]).toHaveProperty("after");
    const forManager = await listAudit(manager, { action: "settings" });
    expect(forManager.total).toBe(forOwner.total);
    expect(forManager.rows[0]).not.toHaveProperty("after");
    expect(forManager.rows[0]).not.toHaveProperty("before");
    expect((await listAudit(owner, { action: "settings", from: today, to: today })).total).toBe(forOwner.total);
    expect((await listAudit(owner, { action: "settings", to: addDays(today, -1) })).total).toBe(0);
    const late = await db.auditLog.create({
      data: {
        actorId: owner.userId,
        action: "settings.change",
        entityType: "Setting",
        entityId: "late.minute",
        at: cairoTimeToUtc("2001-05-10", "23:59"),
      },
    });
    expect((await listAudit(owner, { entityId: "late.minute", from: "2001-05-10", to: "2001-05-10" })).total).toBe(1);
    expect(late.id).toBeTruthy();
    const facets = await auditFacets(manager);
    expect(facets.actions).toEqual(expect.arrayContaining(["settings"]));
    expect(facets.actors.map((a) => a.id)).toEqual(expect.arrayContaining([manager.userId, acc.userId]));
  });

  it("contractor payment: a retried submit records it once; any difference or another user is refused", async () => {
    const contractor = await db.contractor.create({ data: { name: "مقاول سباكة", trades: ["سباكة"] } });
    await db.contractorAssignment.create({
      data: { projectId, contractorId: contractor.id, trade: "سباكة", basis: "LUMPSUM", agreedTotal: "20000" },
    });
    const cmid = randomUUID();
    const input = {
      projectId,
      contractorId: contractor.id,
      amount: "2500.5",
      method: "CASH" as const,
      paidAt: today,
      clientMutationId: cmid,
    };
    const [x, y] = await Promise.all([recordContractorPayment(acc, input), recordContractorPayment(acc, input)]);
    expect(x.paymentId).toBe(y.paymentId);
    const again = await recordContractorPayment(acc, { ...input, amount: "2500.50" });
    expect(again).toEqual({ paymentId: x.paymentId, replay: true });
    expect(await db.contractorPayment.count({ where: { clientMutationId: cmid } })).toBe(1);
    expect(await db.projectCostEntry.count({ where: { source: "LABOR", sourceId: x.paymentId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "contractor.payment", entityId: x.paymentId } })).toBe(1);
    for (const changed of [
      { amount: "2600" },
      { method: "BANK_TRANSFER" as const },
      { paidAt: addDays(today, -1) },
      { projectId: otherProjectId },
    ])
      expect((await status(recordContractorPayment(acc, { ...input, ...changed }))).code).toBe("DUPLICATE_MUTATION");
    // another accountant reusing the id never gets the first one's payment
    const acc2: Ctx = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    expect((await status(recordContractorPayment(acc2, input))).code).toBe("DUPLICATE_MUTATION");
  });

  it("search: scoped like the list pages; Arabic spellings match; clients get nothing", async () => {
    const forOwner = await globalSearch(owner, "فيلا");
    expect(forOwner.filter((h) => h.kind === "project").map((h) => h.id)).toEqual(
      expect.arrayContaining([projectId, otherProjectId]),
    );
    // field roles have no search and can't open the staff pages a hit would link to
    expect(await globalSearch(eng, "فيلا")).toEqual([]);
    expect(await globalSearch(client, "فيلا")).toEqual([]);
    // أ/ا and ة/ه are the same letter for search
    await db.client.update({ where: { id: clientId }, data: { name: "أسامة عبد الله" } });
    expect((await globalSearch(acc, "اسامه")).map((h) => h.id)).toContain(clientId);
    expect(await globalSearch(owner, "ف")).toEqual([]); // two characters at least
    // regex metacharacters and LIKE wildcards are literal
    expect(await globalSearch(owner, ".*")).toEqual([]);
    expect(await globalSearch(owner, "%%")).toEqual([]);
    expect(await globalSearch(owner, "__")).toEqual([]);
  });
});
