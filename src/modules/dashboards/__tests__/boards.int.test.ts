/**
 * Every number on a board equals the count of the list it links to (docs/modules/11 "Dashboards"), and the charts
 * agree with the screens they summarise.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { ensureUnits, buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildAcceptedVersion } from "@/test/fixtures/projects";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { decide } from "@/modules/approvals/service";
import * as est from "@/modules/estimates/service";
import { unbilledReceipts } from "@/modules/inventory/bills/repo";
import { postMovement } from "@/modules/inventory/service";
import {
  changeOrdersWaiting,
  devicesWaiting,
  inboxCounts,
  inboxSites,
  listInbox,
  suggestedPhotos,
} from "@/modules/approvals/repo";
import { exceptionsQueue } from "@/modules/attendance/repo";
import { listClients, pipelineStats, visitsWeek } from "@/modules/crm/repo";
import { custodyOverview } from "@/modules/custody/repo";
import { listEstimates } from "@/modules/estimates/repo";
import { listFilter } from "@/modules/estimates/schema";
import { lockBoard, listPayments } from "@/modules/finance/repo";
import { positionTrend } from "@/modules/finance/position";
import { storeRows } from "@/modules/inventory/repo";
import { countPhotos } from "@/modules/media/gallery";
import { overtimeQueue } from "@/modules/payroll/repo";
import { listProjects } from "@/modules/projects/repo";
import { reviewQueue } from "@/modules/reports/repo";
import { accountantBoard, managerBoard, ownerBoard, type WaitingKey } from "../repo";

describe("boards: every number equals the list behind it (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let acc: Ctx;
  let eng: Ctx;
  let projectId: string;
  let otherId: string;
  let clientId: string;
  let employeeId: string;
  const today = todayCairo();
  const tag = () => randomUUID().slice(0, 8);
  const at = (day: string, hm = "12:00") => cairoTimeToUtc(day, hm);
  let sentTotal: string;

  async function buildSentVersion() {
    const cat = await buildBrickCatalog(db);
    const client = await db.client.create({
      data: { code: `CL-S-${tag()}`, name: "عميل مقايسة", phone: "01011112223", stage: "ESTIMATE" },
    });
    const e = await est.createEstimate(manager, {
      from: { kind: "blank" },
      title: "تشطيب شقة",
      regionId: cat.region.id,
      clientId: client.id,
    });
    const { sectionId } = await est.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    await est.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: cat.item.id,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    await est.submitForReview(manager, e.versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: e.versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    await est.sendVersion(manager, e.versionId);
    const v = await db.estimateVersion.findUniqueOrThrow({ where: { id: e.versionId } });
    sentTotal = v.grandTotal.toFixed(2);
  }

  beforeAll(async () => {
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    acc = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    const engId = (await buildUser(db, { role: "SITE_ENGINEER", name: "م. كريم" })).id;
    const a = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    const b = await buildProject(db);
    projectId = a.project.id;
    otherId = b.project.id;
    clientId = a.client.id;
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    const emp = await db.employee.create({
      data: { userId: engId, code: `E-${tag()}`, fullName: "م. كريم", hireDate: new Date("2026-01-01") },
    });
    employeeId = emp.id;

    // approval requests: 2 estimates, 3 over-plan, 1 purchase (at the manager's step), one of them on a site
    const request = async (subjectType: "ESTIMATE_VERSION" | "STOCK_VARIANCE" | "PURCHASE_REQUEST", ageH: number) => {
      await db.approvalRequest.create({
        data: {
          subjectType,
          subjectId: `s_${randomUUID()}`,
          summary: `طلب ${subjectType}`,
          requestedById: engId,
          projectId: subjectType === "ESTIMATE_VERSION" ? null : projectId,
          createdAt: new Date(Date.now() - ageH * 3600_000),
          steps: { create: [{ stepNo: 1, requiredRole: "MANAGER" }] },
        },
      });
    };
    await request("ESTIMATE_VERSION", 2);
    await request("ESTIMATE_VERSION", 50);
    for (let k = 0; k < 3; k++) await request("STOCK_VARIANCE", 5);
    await request("PURCHASE_REQUEST", 30);

    // daily reports: submitted, incomplete and missing wait; accepted does not
    for (const [k, status] of (["SUBMITTED", "INCOMPLETE", "MISSING", "ACCEPTED"] as const).entries()) {
      const report = await db.dailyReport.create({
        data: {
          projectId,
          authorId: engId,
          workDate: asDbDate(addDays(today, -k)),
          status: status === "ACCEPTED" ? "SUBMITTED" : status,
          incompleteReason: status === "INCOMPLETE" ? "مطر" : null,
          submittedAt: status === "MISSING" ? null : new Date(),
        },
      });
      if (status === "ACCEPTED")
        await db.dailyReport.update({
          where: { id: report.id },
          data: { status, reviewedById: manager.userId, reviewedAt: new Date() },
        });
    }

    for (const [pid, visibility] of [
      [projectId, "PENDING_CLIENT"],
      [projectId, "PENDING_CLIENT"],
      [otherId, "PENDING_CLIENT"],
      [projectId, "INTERNAL"],
    ] as const)
      await db.mediaAsset.create({
        data: {
          kind: "PHOTO",
          storageKey: `t/${randomUUID()}.jpg`,
          mime: "image/jpeg",
          sizeBytes: 1,
          visibility,
          projectId: pid,
          uploadedById: engId,
          takenAt: new Date(),
        },
      });

    const account = await db.custodyAccount.create({ data: { employeeId } });
    for (const amount of ["120.00", "80.00"])
      await db.custodyTransaction.create({
        data: {
          accountId: account.id,
          type: "SPEND",
          status: "PENDING",
          amount,
          projectId,
          category: "مسامير",
          occurredAt: new Date(),
          createdById: engId,
        },
      });

    const co = await db.changeOrder.create({
      data: { projectId, number: `CO-${tag()}`, title: "تغيير أرضيات", supervisionPct: "10" },
    });
    await db.changeOrder.update({ where: { id: co.id }, data: { status: "PENDING_CLIENT", submittedAt: new Date() } });
    await db.device.create({ data: { userId: engId, label: "موبايل جديد", approved: false } });
    await db.device.create({ data: { userId: engId, label: "القديم", approved: true, approvedAt: new Date() } });

    for (const [k, kind] of (["LATE_ARRIVAL", "NEW_DEVICE", "ABSENCE"] as const).entries())
      await db.attendanceException.create({
        data: {
          employeeId,
          projectId,
          workDate: asDbDate(k === 2 ? addDays(today, -3) : today),
          kind,
          dedupeKey: `t:${randomUUID()}`,
        },
      });
    await db.overtimeRequest.create({
      data: { employeeId, workDate: asDbDate(today), minutes: 60, reason: "صبة", createdById: manager.userId },
    });
    for (const day of [addDays(today, -2), addDays(today, 2)])
      await db.siteVisit.create({ data: { clientId, scheduledAt: at(day), engineerId: engId } });

    // stock: cement received past its plan (the over-plan receipt is approved), sand within it, both unbilled
    const units = await ensureUnits(db);
    const material = async (name: string) =>
      (await db.material.create({ data: { nameAr: name, baseUnitId: units.bag!, searchKey: name } })).id;
    const cement = await material("أسمنت");
    const sand = await material("رمل");
    const supplierId = (await db.supplier.create({ data: { name: `مورد ${tag()}` } })).id;
    for (const [materialId, received] of [
      [cement, "120"],
      [sand, "40"],
    ] as const) {
      const plan = await db.stockPlan.create({
        data: { projectId, materialId, plannedQty: 0, revisedQty: 0, plannedUnitCost: "10" },
      });
      await db.stockPlanRevision.create({
        data: { planId: plan.id, source: "INITIAL", sourceId: tag(), delta: "100", createdById: owner.userId },
      });
      const r = await postMovement(owner, {
        projectId,
        type: "RECEIPT",
        materialId,
        unitId: units.bag!,
        qty: received,
        unitCost: "10",
        supplierId,
        noPhotoReason: "اختبار",
        varianceReason: "زيادة",
      });
      if (r.status === "PENDING_APPROVAL") {
        const req = await db.approvalRequest.findFirstOrThrow({
          where: { subjectType: "STOCK_VARIANCE", status: "PENDING", requestedById: owner.userId },
        });
        await decide(owner, { requestId: req.id, decision: "APPROVED" });
      }
    }

    // two estimates sent this month, one of them accepted
    await buildAcceptedVersion(db, manager);
    await buildSentVersion();

    // pipeline
    await db.client.create({
      data: { code: `CL-${tag()}`, name: "عميل زيارة", phone: "01000000001", stage: "VISIT" },
    });
  });

  const rowOf = async (ctx: Ctx, key: WaitingKey) => (await managerBoard(ctx)).waiting.find((w) => w.key === key);

  it("manager board: one row per kind of waiting work, each equal to the list it opens", async () => {
    const lists: Record<WaitingKey, [string, () => Promise<number>]> = {
      estimates: [
        "/approvals?type=ESTIMATE_VERSION",
        async () => (await listInbox(manager, { type: "ESTIMATE_VERSION" })).length,
      ],
      variances: [
        "/approvals?type=STOCK_VARIANCE",
        async () => (await listInbox(manager, { type: "STOCK_VARIANCE" })).length,
      ],
      purchases: [
        "/approvals?type=PURCHASE_REQUEST",
        async () => (await listInbox(manager, { type: "PURCHASE_REQUEST" })).length,
      ],
      reports: ["/reports?all=1", async () => (await reviewQueue(manager, { filter: "all" })).rows.length],
      photos: [
        "/approvals?type=MEDIA_PUBLISH",
        async () => (await suggestedPhotos(manager)).reduce((n, g) => n + g.count, 0),
      ],
      custody: ["/custody", async () => (await custodyOverview(manager)).reduce((n, r) => n + r.pendingCount, 0)],
      changeOrders: ["/approvals?type=CHANGE_ORDER", async () => (await changeOrdersWaiting(manager)).length],
      devices: ["/approvals?type=DEVICE", async () => (await devicesWaiting(manager)).length],
      exceptions: ["/attendance/exceptions", async () => (await exceptionsQueue(manager)).total],
      overtime: [
        "/payroll/overtime",
        async () => (await overtimeQueue(manager)).filter((r) => r.status === "PENDING").length,
      ],
      visits: ["/visits", async () => (await visitsWeek(manager, {})).overdue.length],
    };
    const board = await managerBoard(manager);
    const counts = Object.fromEntries(board.waiting.map((w) => [w.key, w.count]));
    expect(counts).toEqual({
      estimates: 2,
      variances: 3,
      purchases: 1,
      reports: 3,
      photos: 3,
      custody: 2,
      changeOrders: 1,
      devices: 1,
      exceptions: 3,
      overtime: 1,
      visits: 1,
    });
    for (const w of board.waiting) {
      const [href, count] = lists[w.key];
      expect(w.href, w.key).toBe(href);
      expect(w.count, w.key).toBe(await count());
    }
    // the gallery of each site shows the same photos the inbox counts
    for (const g of await suggestedPhotos(manager))
      expect(g.count).toBe(await countPhotos(manager, g.project.id, { visibility: "PENDING_CLIENT" }));
    expect((await rowOf(manager, "custody"))?.count).toBe(2);
  });

  it("inbox: oldest first with the waiting time, filtered by site; an accountant gets only what is theirs", async () => {
    const all = await listInbox(manager);
    expect(all.map((i) => i.createdAt)).toEqual([...all.map((i) => i.createdAt)].sort());
    expect(all[0]!.waitingHours).toBeGreaterThanOrEqual(50);
    const onSite = await listInbox(manager, { projectId });
    expect(onSite).toHaveLength(4);
    expect(onSite.every((i) => i.projectName !== null)).toBe(true);
    expect((await inboxCounts(manager, { projectId })).STOCK_VARIANCE).toBe(3);
    expect((await inboxSites(manager)).map((s) => s.id)).toContain(projectId);
    expect(await listInbox(acc)).toEqual([]);
    await expect(changeOrdersWaiting(acc)).resolves.toEqual([]);
    await expect(suggestedPhotos(acc)).resolves.toEqual([]);
    expect((await devicesWaiting(acc)).length).toBe(1);
    await expect(listInbox(eng)).rejects.toMatchObject({ status: 403 });
  });

  it("owner: today's exceptions, position trend, stock by site, pipeline, estimates sent and accepted", async () => {
    const o = await ownerBoard(owner);
    expect(o.todayExceptions).toHaveLength(2);
    expect(o.kpis.exceptionsToday).toBe(2);
    expect(o.kpis.activeProjects).toBe((await listProjects(owner, { status: "ACTIVE" })).length);
    expect(o.trend).toEqual(await positionTrend());
    expect(o.trend.at(-1)!.position).toBe(o.hero.position);

    const site = o.stock!.find((s) => s.projectId === projectId)!;
    expect(o.stock![0]!.projectId).toBe(projectId);
    expect(site.overCount).toBe((await storeRows(owner, projectId, "over")).length);
    expect(site).toMatchObject({ overCount: 1, plannedValue: "2000.00", actualValue: "1600.00", percent: "80.0" });
    expect(site.worst).toMatchObject({ name: "أسمنت", percent: "120.0" });

    const stats = await pipelineStats(owner, { months: 2 });
    for (const s of o.pipeline!.stages) {
      expect(s.now).toBe(stats.current[s.stage]);
      expect(s.now, s.stage).toBe((await listClients(owner, { stage: s.stage, page: 1, view: "table" })).total);
    }
    expect(o.pipeline!.stages.find((s) => s.stage === "VISIT")!.now).toBe(1);

    expect(o.estimates).toHaveLength(12);
    const list = await listEstimates(owner, listFilter.parse({ status: "SENT" }));
    expect(o.kpis.pipelineCount).toBe(list.total);
    expect(list.total).toBe(1);
    expect(o.estimates!.at(-1)).toMatchObject({ month: today.slice(0, 7), sent: 2, accepted: 1 });
    expect(o.estimates!.at(-1)!.acceptedValue).not.toBe("0.00");
    expect(o.kpis.pipeline).toBe(sentTotal);
  });

  it("accountant: position, credits without an invoice and locks match their screens", async () => {
    await db.clientPayment.create({
      data: { clientId, amount: "900", method: "CASH", receivedAt: at(today), recordedById: acc.userId },
    });
    const a = await accountantBoard(acc);
    expect(a.position.now).toBe(a.position.trend.at(-1)!.position);
    const credits = (await listPayments(acc)).filter((p) => p.credit !== "0.00");
    expect(a.credits.rows).toHaveLength(credits.length);
    expect(a.credits).toMatchObject({ total: "900.00" });
    const locks = await lockBoard(acc);
    expect(a.suggestions).toBe(locks.suggestions.length);
    expect(a.locked).toBe(locks.locks.length);
    expect(a.custody.count).toBe((await custodyOverview(acc)).reduce((n, r) => n + r.pendingCount, 0));
    expect(a.unbilled.total).toBe((await unbilledReceipts(acc, {})).total);
    expect(a.unbilled.total).toBe(2);
  });
});
