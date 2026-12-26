import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { expectPortalSafe } from "@/test/portal-safety";
import { uploadImage } from "@/modules/media/service";
import { portalEstimate } from "@/modules/portal/repo";
import * as reportsRepo from "@/modules/reports/repo";
import * as reports from "@/modules/reports/service";
import { lineProgress } from "../progress";
import { fieldTasksToday, projectTasks, projectTemplates } from "../repo";
import * as tasks from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};

const jpeg = async () =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 30, g: 90, b: 40 } } })
    .jpeg()
    .toBuffer();

describe("tasks and reports: completion batch (real Postgres)", () => {
  let manager: Ctx;
  let eng: Ctx;
  let eng2: Ctx;
  let client: Ctx;
  let projectId: string;
  let project2: string;
  let lineId: string;
  let line2Id: string;
  const today = todayCairo();
  const tomorrow = addDays(today, 1);
  const m = () => ({ clientMutationId: randomUUID() });

  const session = async (userId: string, pid: string, workDate = today) => {
    await db.attendanceSession.updateMany({
      where: { userId, checkOutAt: null },
      data: {
        checkOutAt: new Date(Math.max(Date.now(), cairoTimeToUtc(today, "17:00").getTime())),
        autoClosed: true,
      },
    });
    return db.attendanceSession.create({
      data: {
        userId,
        projectId: pid,
        workDate: asDbDate(workDate),
        checkInAt: cairoTimeToUtc(workDate, "08:00"),
        checkInLat: "30.1",
        checkInLng: "31.6",
        checkInAccuracy: 8,
        checkInDistance: 0,
      },
    });
  };
  const engineer = async (pid = projectId): Promise<Ctx> => {
    const u = await buildUser(db, { role: "SITE_ENGINEER" });
    await db.projectMember.create({ data: { projectId: pid, userId: u.id, role: "SITE_ENGINEER" } });
    return { userId: u.id, role: "SITE_ENGINEER", projectIds: [pid] };
  };
  const newTask = async (who: Ctx, extra: Record<string, unknown> = {}) =>
    (
      await tasks.createTask(manager, {
        projectId,
        assigneeId: who.userId,
        workDate: today,
        title: "محارة الصالة",
        requiresPhoto: false,
        ...extra,
      })
    ).taskId;
  const row = (id: string) => db.task.findUniqueOrThrow({ where: { id } });
  const notes = (userId: string, type?: string) =>
    db.notification.findMany({ where: { userId, ...(type ? { type } : {}) }, orderBy: { createdAt: "asc" } });
  const form = async (id: string, patch: Record<string, unknown> = {}) => {
    const t = await row(id);
    return {
      taskId: id,
      assigneeId: t.assigneeId,
      workDate: t.workDate.toISOString().slice(0, 10),
      title: t.title,
      clientLabel: t.clientLabel,
      clientVisible: t.clientVisible,
      description: t.description,
      priority: t.priority,
      estimateLineId: t.estimateLineId,
      contractorId: t.contractorId,
      expectedQty: t.expectedQty?.toString() ?? null,
      requiresPhoto: t.requiresPhoto,
      checklist: (t.checklist as { text: string }[] | null)?.map((x) => x.text) ?? [],
      ...patch,
    };
  };

  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`; // a cold connection on a busy machine outlasts the transaction wait
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    const p1 = await buildProject(db);
    const p2 = await buildProject(db);
    projectId = p1.project.id;
    project2 = p2.project.id;
    eng = await engineer();
    eng2 = await engineer(project2);
    const clientUser = await buildUser(db, { role: "CLIENT" });
    await db.projectMember.create({ data: { projectId, userId: clientUser.id, role: "CLIENT" } });
    client = { userId: clientUser.id, role: "CLIENT", projectIds: [projectId], clientId: p1.client.id };
    const region = await db.region.create({ data: { nameAr: `منطقة ${randomUUID().slice(0, 6)}` } });
    const estimate = await db.estimate.create({
      data: { number: `EST-T-${randomUUID().slice(0, 6)}`, title: "فيلا", clientId: p1.client.id },
    });
    const version = await db.estimateVersion.create({
      data: {
        estimateId: estimate.id,
        versionNo: 1,
        regionId: region.id,
        supervisionPct: "15",
        priceListAsOf: new Date(),
      },
    });
    const section = await db.estimateSection.create({ data: { versionId: version.id, titleAr: "محارة" } });
    const line = (title: string, qty: string, sortOrder: number) =>
      db.estimateLine.create({
        data: {
          versionId: version.id,
          sectionId: section.id,
          descriptionSnapshotAr: title,
          unitSnapshot: "m2",
          qty,
          sortOrder,
        },
      });
    lineId = (await line("محارة حوائط", "40", 0)).id;
    line2Id = (await line("دهانات", "100", 1)).id;
    await db.project.update({ where: { id: projectId }, data: { acceptedVersionId: version.id } });
  });

  it("checklist: written by the manager, ticked by the assignee after check-in, idempotent, warned when open", async () => {
    const e = await engineer();
    const id = await newTask(e, { checklist: ["رش المية", " بؤج وأوتار ", ""] });
    expect((await row(id)).checklist).toEqual([
      { text: "رش المية", done: false },
      { text: "بؤج وأوتار", done: false },
    ]);
    const tick = { op: "check" as const, index: 0, text: "رش المية", done: true, ...m() };
    expect(await code(tasks.fieldTask(e, id, tick))).toBe("NOT_CHECKED_IN");
    await session(e.userId, projectId);
    expect(await code(tasks.fieldTask(eng2, id, tick))).toBe("NOT_FOUND");
    await tasks.fieldTask(e, id, tick);
    expect((await tasks.fieldTask(e, id, tick)).replay).toBe(true);
    await tasks.fieldTask(e, id, { ...tick, done: false, ...m() });
    // the first delivery again, late: it does not undo the newer untick
    await tasks.fieldTask(e, id, tick);
    expect((await row(id)).checklist).toMatchObject([{ done: false }, { done: false }]);
    await tasks.fieldTask(e, id, { ...tick, ...m() });
    const seen = (await projectTasks(manager, projectId, today, today)).find((x) => x.id === id)!;
    expect(seen.checklist.filter((c) => c.done)).toHaveLength(1);
    // open lines: finished only after the engineer says so
    expect(await code(tasks.fieldTask(e, id, { op: "complete", ...m() }))).toBe("VALIDATION");
    expect((await row(id)).status).toBe("TODO");
    await tasks.fieldTask(e, id, { op: "complete", openChecklistOk: true, ...m() });
    expect((await row(id)).status).toBe("DONE");
    expect(await code(tasks.fieldTask(e, id, { ...tick, done: false, ...m() }))).toBe("TASK_STATE");
    // a line that no longer exists
    const other = await newTask(e, { checklist: ["أ"] });
    expect(await code(tasks.fieldTask(e, other, { op: "check", index: 0, text: "ب", done: true, ...m() }))).toBe(
      "CHECKLIST_CHANGED",
    );
  });

  it("edit: every field while open; the engineer hears when it is new or moved; done, cancelled, reviewed refuse", async () => {
    const a = await engineer();
    const b = await engineer();
    const id = await newTask(a, { checklist: ["أ", "ب"] });
    await db.task.update({
      where: { id },
      data: {
        checklist: [
          { text: "أ", done: true },
          { text: "ب", done: false },
        ],
      },
    });
    await tasks.updateTask(
      manager,
      await form(id, {
        title: "محارة الأوضة",
        description: "الدور الأول",
        priority: 1,
        expectedQty: "12.5",
        estimateLineId: lineId,
        checklist: ["أ", "ج"],
      }),
    );
    expect(await row(id)).toMatchObject({ title: "محارة الأوضة", description: "الدور الأول", priority: 1 });
    expect((await row(id)).checklist).toEqual([
      { text: "أ", done: true },
      { text: "ج", done: false },
    ]);
    expect(await notes(a.userId, "task.moved")).toHaveLength(0);
    await tasks.updateTask(manager, await form(id, { workDate: tomorrow }));
    expect(await notes(a.userId, "task.moved")).toHaveLength(1);
    await tasks.updateTask(manager, await form(id, { assigneeId: b.userId }));
    expect(await notes(b.userId, "task.assigned")).toHaveLength(1);

    const cancelled = await newTask(a);
    await tasks.cancelTask(manager, { taskId: cancelled, reason: "غلط" });
    expect(await code(tasks.updateTask(manager, await form(cancelled)))).toBe("TASK_CANCELLED");
    await session(a.userId, projectId);
    const done = await newTask(a);
    await tasks.fieldTask(a, done, { op: "complete", ...m() });
    expect(await code(tasks.updateTask(manager, await form(done)))).toBe("TASK_STATE");
    expect(await code(tasks.updateTask(a, await form(done)))).toBe("FORBIDDEN");
  });

  it("move to tomorrow: a free task moves; a reported or recurring one is copied once", async () => {
    const e = await engineer();
    const free = await newTask(e);
    expect(await tasks.moveToTomorrow(manager, { taskId: free })).toMatchObject({ taskId: free, copied: false });
    expect((await row(free)).workDate).toEqual(asDbDate(tomorrow));
    expect(await notes(e.userId, "task.moved")).toHaveLength(1);

    await session(e.userId, projectId);
    const inReport = await newTask(e, { checklist: ["أ"], description: "تفاصيل" });
    const r = await reports.submitReport(e, { projectId, summary: "x", ...m() });
    await reports.reviewReport(manager, { reportId: r.reportId, decision: "ACCEPT" });
    const copy = await tasks.moveToTomorrow(manager, { taskId: inReport });
    expect(copy.copied).toBe(true);
    expect((await tasks.moveToTomorrow(manager, { taskId: inReport })).taskId).toBe(copy.taskId);
    expect(await row(inReport)).toMatchObject({ workDate: asDbDate(today), status: "TODO" });
    expect(await row(copy.taskId)).toMatchObject({
      workDate: asDbDate(tomorrow),
      status: "TODO",
      description: "تفاصيل",
      dailyReportId: null,
    });
    const seen = (await projectTasks(manager, projectId, today, today)).find((x) => x.id === inReport)!;
    expect(seen.movedTo).toBe(tomorrow);

    const tpl = await tasks.createTemplate(manager, {
      projectId,
      assigneeId: e.userId,
      title: "جرد",
      recurrence: "DAILY",
      startsOn: today,
    });
    const e2 = await engineer();
    const tpl2 = await tasks.createTemplate(manager, {
      projectId,
      assigneeId: e2.userId,
      title: "نضافة",
      recurrence: "DAILY",
      startsOn: today,
    });
    await tasks.generateRecurring(today, projectId);
    const gen = await db.task.findFirstOrThrow({ where: { templateId: tpl2.templateId } });
    const moved = await tasks.moveToTomorrow(manager, { taskId: gen.id });
    expect(moved.copied).toBe(true);
    expect((await row(gen.id)).status).toBe("CANCELLED");
    // the day's slot stays taken: the generator does not bring it back
    await tasks.generateRecurring(today, projectId);
    expect(await db.task.count({ where: { templateId: tpl2.templateId, workDate: asDbDate(today) } })).toBe(1);
    await tasks.setTemplateActive(manager, tpl.templateId, false);
    await tasks.setTemplateActive(manager, tpl2.templateId, false);

    const done = await newTask(e2);
    await session(e2.userId, projectId);
    await tasks.fieldTask(e2, done, { op: "complete", ...m() });
    expect(await code(tasks.moveToTomorrow(manager, { taskId: done }))).toBe("TASK_STATE");
  });

  it("bulk assign: one row per pair, refused pairs listed", async () => {
    const r = await tasks.bulkAssign(manager, {
      workDate: tomorrow,
      title: "استلام خامات",
      priority: 1,
      checklist: ["عدّ الشكاير"],
      targets: [
        { projectId, assigneeId: eng.userId },
        { projectId: project2, assigneeId: eng2.userId },
        { projectId: project2, assigneeId: eng.userId }, // not on that site
      ],
    });
    expect(r.taskIds).toHaveLength(2);
    expect(r.refused).toEqual([{ projectId: project2, assigneeId: eng.userId, code: "ASSIGNEE_NOT_MEMBER" }]);
    expect(await db.task.count({ where: { title: "استلام خامات" } })).toBe(2);
    expect(await notes(eng2.userId, "task.assigned")).not.toHaveLength(0);
  });

  it("notifications: assigned in-app, pushed only for today or tomorrow; opens the engineer's tasks", async () => {
    const e = await engineer();
    await newTask(e, { title: "النهارده" });
    await newTask(e, { title: "بعدين", workDate: addDays(today, 5) });
    const n = await notes(e.userId, "task.assigned");
    expect(n.map((x) => [x.body?.includes("النهارده"), x.pushedAt === null])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(n[0]!.url).toBe(`/projects/${projectId}/tasks`);
  });

  it("templates: every field, editable, copied to each day's task, and they say when they next run", async () => {
    const e = await engineer();
    const input = {
      projectId,
      assigneeId: e.userId,
      title: "تنظيف",
      clientLabel: "تنظيف الموقع",
      description: "كل الأدوار",
      recurrence: "DAILY",
      priority: 1,
      requiresPhoto: false,
      checklist: ["السلم", "الحمام"],
      startsOn: addDays(today, 2),
    };
    const { templateId } = await tasks.createTemplate(manager, input);
    let tpl = (await projectTemplates(manager, projectId)).find((x) => x.id === templateId)!;
    expect(tpl).toMatchObject({ priority: 1, requiresPhoto: false, checklist: ["السلم", "الحمام"] });
    expect(tpl.nextRun).toBe(addDays(today, 2));
    await tasks.updateTemplate(manager, { ...input, templateId, title: "تنظيف آخر اليوم", startsOn: today });
    await tasks.generateRecurring(today, projectId);
    const t = await db.task.findFirstOrThrow({ where: { templateId } });
    expect(t).toMatchObject({ title: "تنظيف آخر اليوم", clientLabel: "تنظيف الموقع", priority: 1 });
    expect(t.checklist).toEqual([
      { text: "السلم", done: false },
      { text: "الحمام", done: false },
    ]);
    tpl = (await projectTemplates(manager, projectId)).find((x) => x.id === templateId)!;
    expect(tpl.nextRun).toBe(tomorrow);
    await tasks.setTemplateActive(manager, templateId, false);
    tpl = (await projectTemplates(manager, projectId)).find((x) => x.id === templateId)!;
    expect(tpl.nextRun).toBeNull();
  });

  it("progress per line: accepted done quantity ÷ planned, capped, on the portal (percentage only) and for staff", async () => {
    const e = await engineer();
    await session(e.userId, projectId);
    const a = await newTask(e, { estimateLineId: lineId, expectedQty: "40" });
    const b = await newTask(e, { estimateLineId: line2Id });
    await tasks.fieldTask(e, a, { op: "complete", doneQty: "50", ...m() });
    await tasks.fieldTask(e, b, { op: "complete", doneQty: "25", ...m() });
    const pct = async () => (await portalEstimate(client, projectId)).sections[0]!.lines.map((l) => l.progress);
    expect(await pct()).toEqual(["0", "0"]); // nothing accepted yet
    const r = await reports.submitReport(e, { projectId, summary: "x", ...m() });
    await reports.reviewReport(manager, { reportId: r.reportId, decision: "ACCEPT" });
    expect(await pct()).toEqual(["100", "25"]);
    expectPortalSafe(await portalEstimate(client, projectId));
    expect((await lineProgress(manager, projectId)).map((l) => l.progress)).toEqual(["100", "25"]);
  });

  it("the day's material requests show on the report form and to the reviewer", async () => {
    const e = await engineer();
    await session(e.userId, projectId);
    const unit = await db.unit.create({
      data: { code: `u-${randomUUID().slice(0, 6)}`, nameAr: "شيكارة", nameEn: "bag" },
    });
    const material = await db.material.create({
      data: { code: `M-${randomUUID().slice(0, 6)}`, nameAr: "أسمنت", baseUnitId: unit.id },
    });
    await db.purchaseRequest.create({
      data: {
        projectId,
        createdById: e.userId,
        lines: { create: [{ materialId: material.id, qty: "20", unitId: unit.id }] },
      },
    });
    const draft = await reportsRepo.reportDraft(e, projectId);
    expect(draft.requests).toMatchObject([{ status: "PENDING", lines: [{ material: "أسمنت", qty: "20" }] }]);
    const r = await reports.submitReport(e, { projectId, tomorrowNeeds: "أسمنت", ...m() });
    const detail = await reportsRepo.reportDetail(manager, r.reportId);
    expect(detail.requests).toHaveLength(1);
    expect(detail.tomorrowNeeds).toBe("أسمنت");
  });

  it("notifications: the manager hears a report arrive, the engineer hears accept and reject (that day, that site)", async () => {
    const e = await engineer();
    await session(e.userId, projectId);
    const before = (await notes(manager.userId, "report.submitted")).length;
    const r = await reports.submitReport(e, { projectId, summary: "x", ...m() });
    await reports.submitReport(e, { projectId, summary: "y", ...m() }); // an edit does not ring again
    const inbox = await notes(manager.userId, "report.submitted");
    expect(inbox).toHaveLength(before + 1);
    expect(inbox.at(-1)).toMatchObject({ url: `/reports/${r.reportId}` });
    expect(inbox.at(-1)!.pushedAt).not.toBeNull(); // in-app only
    await reports.reviewReport(manager, { reportId: r.reportId, decision: "REJECT", comment: "صوّر الحيطة" });
    const url = `/field/report?projectId=${projectId}&workDate=${today}`;
    expect(await notes(e.userId, "report.rejected")).toMatchObject([{ url, body: "صوّر الحيطة" }]);
    const recent = await reportsRepo.ownRecent(e);
    expect(recent[0]).toMatchObject({ status: "REJECTED", workDate: today, reviewComment: "صوّر الحيطة", projectId });

    const e2 = await engineer();
    await session(e2.userId, projectId);
    const ok = await reports.submitReport(e2, { projectId, summary: "x", ...m() });
    await reports.bulkAccept(manager, { reportIds: [ok.reportId] });
    const accepted = await notes(e2.userId, "report.accepted");
    expect(accepted).toHaveLength(1);
    expect(accepted[0]!.pushedAt).not.toBeNull();
  });

  it("review queue keeps old unreviewed reports, filters them, and counts task photos", async () => {
    const e = await engineer(project2);
    const old = addDays(today, -40);
    const s = await db.dailyReport.create({
      data: {
        projectId: project2,
        authorId: e.userId,
        workDate: asDbDate(old),
        status: "SUBMITTED",
        submittedAt: new Date(),
      },
    });
    const all = await reportsRepo.reviewQueue(manager);
    expect(all.rows.map((r) => r.id)).toContain(s.id);
    const mine = await reportsRepo.reviewQueue(manager, { projectId: project2, authorId: e.userId });
    expect(mine.rows.map((r) => r.id)).toEqual([s.id]);
    expect((await reportsRepo.reviewQueue(manager, { date: old, authorId: e.userId })).rows).toHaveLength(1);
    expect((await reportsRepo.reviewQueue(manager, { date: today, authorId: e.userId })).rows).toHaveLength(0);
    expect(mine.options.engineers.map((x) => x.id)).toContain(e.userId);

    const p = await engineer();
    await session(p.userId, projectId);
    const t = await newTask(p, { requiresPhoto: true });
    const photo = await uploadImage(p, {
      data: await jpeg(),
      mime: "image/jpeg",
      kind: "PHOTO",
      projectId,
      clientMutationId: randomUUID(),
    });
    await tasks.fieldTask(p, t, { op: "complete", photoIds: [photo.mediaId], ...m() });
    const r = await reports.submitReport(p, { projectId, summary: "x", ...m() });
    const q = await reportsRepo.reviewQueue(manager, { authorId: p.userId });
    expect(q.rows.find((x) => x.id === r.reportId)).toMatchObject({ photos: 1, taskCount: 1 });
  });

  it("missing list follows reports.lateSubmitDays; the month report totals what was handed in", async () => {
    const e = await engineer();
    const d = addDays(today, -4);
    await db.dailyReport.create({
      data: { projectId, authorId: e.userId, workDate: asDbDate(d), status: "MISSING" },
    });
    const set = (value: number) =>
      db.setting.upsert({
        where: { key: "reports.lateSubmitDays" },
        update: { value },
        create: { key: "reports.lateSubmitDays", value },
      });
    await set(2);
    expect(await reportsRepo.ownMissing(e)).toHaveLength(0);
    await set(5);
    expect(await reportsRepo.ownMissing(e)).toHaveLength(1);
    await session(e.userId, projectId, d);
    expect((await reportsRepo.reportDraft(e, projectId, d)).editable).toBe(true);
    await set(2);
    expect((await reportsRepo.reportDraft(e, projectId, d)).editable).toBe(false);
    await session(e.userId, projectId);
    await reports.submitReport(e, { projectId, summary: "x", ...m() });
    const month = await reportsRepo.monthReport(manager, today.slice(0, 7));
    const mine = month.rows.find((x) => x.userId === e.userId)!;
    expect(mine.reports.handedIn).toBe(mine.reports.submitted + mine.reports.accepted + mine.reports.rejected);
    expect(mine.reports.handedIn).toBeGreaterThanOrEqual(1);
  });

  it("a task further ahead is on the site's list", async () => {
    const e = await engineer();
    const id = await newTask(e, { workDate: addDays(today, 9) });
    expect((await projectTasks(manager, projectId, addDays(today, -6))).map((x) => x.id)).toContain(id);
    await session(e.userId, projectId);
    expect((await fieldTasksToday(e)).sites[0]!.tasks.map((x) => x.id)).not.toContain(id);
  });
});
