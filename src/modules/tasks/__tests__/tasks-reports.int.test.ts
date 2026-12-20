import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import * as attendance from "@/modules/attendance/service";
import { uploadImage } from "@/modules/media/service";
import * as reports from "@/modules/reports/service";
import { fieldTasksToday } from "../repo";
import * as tasks from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code };
  }
};

const jpeg = async (seed = Math.random()) =>
  sharp({
    create: { width: 64, height: 48, channels: 3, background: { r: Math.floor(seed * 255), g: 90, b: 40 } },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: 16,
            height: 16,
            channels: 3,
            background: { r: 255 - Math.floor(seed * 255), g: 10, b: 200 },
          },
        })
          .png()
          .toBuffer(),
        top: Math.floor(seed * 30),
        left: Math.floor(seed * 40),
      },
    ])
    .jpeg()
    .toBuffer();

describe("tasks and daily reports (real Postgres)", () => {
  let manager: Ctx;
  let owner: Ctx;
  let eng: Ctx;
  let engId: string;
  let other: Ctx;
  let projectId: string;
  let project2: string;
  let contractorId: string;
  const today = todayCairo();

  const session = async (userId: string, pid: string, workDate = today, open = true) => {
    // one open session per user (DB): close the current one like the nightly job would
    await db.attendanceSession.updateMany({
      where: { userId, checkOutAt: null },
      // never before today's 08:00 check-in, so the suite also passes between midnight and the morning
      data: {
        checkOutAt: new Date(Math.max(Date.now(), cairoTimeToUtc(today, "17:00").getTime())),
        autoClosed: true,
      },
    });
    const s = await db.attendanceSession.create({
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
    // sessions are created open (DB guard); a closed one is closed like the nightly job does
    if (!open)
      await db.attendanceSession.update({
        where: { id: s.id },
        data: { checkOutAt: cairoTimeToUtc(workDate, "16:00"), autoClosed: true },
      });
    return s;
  };
  const photo = async (ctx: Ctx, pid: string) => {
    const cmid = randomUUID();
    const r = await uploadImage(ctx, {
      data: await jpeg(),
      mime: "image/jpeg",
      kind: "PHOTO",
      projectId: pid,
      clientMutationId: cmid,
    });
    return { id: r.mediaId, cmid };
  };
  const newTask = async (extra: Record<string, unknown> = {}) =>
    (
      await tasks.createTask(manager, {
        projectId,
        assigneeId: engId,
        workDate: today,
        title: "محارة الصالة",
        ...extra,
      })
    ).taskId;

  beforeAll(async () => {
    await db.setting.upsert({
      where: { key: "attendance.challengesPerMinute" },
      update: { value: 1000 },
      create: { key: "attendance.challengesPerMinute", value: 1000 },
    });
    // phase 6: check-out needs the day's report (tested in tasks-reports); this file runs it on
    await db.setting.upsert({
      where: { key: "attendance.checkoutRequiresReport" },
      update: { value: true },
      create: { key: "attendance.checkoutRequiresReport", value: true },
    });
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    engId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const otherId = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const p1 = await buildProject(db, { members: [{ userId: engId, role: "SITE_ENGINEER" }] });
    const p2 = await buildProject(db, { members: [{ userId: otherId, role: "SITE_ENGINEER" }] });
    projectId = p1.project.id;
    project2 = p2.project.id;
    eng = { userId: engId, role: "SITE_ENGINEER", projectIds: [projectId] };
    other = { userId: otherId, role: "SITE_ENGINEER", projectIds: [project2] };
    const c = await db.contractor.create({
      data: { name: `مقاول محارة ${randomUUID().slice(0, 4)}`, phone: "01000000001", trades: ["محارة"] },
    });
    contractorId = c.id;
    await db.contractorAssignment.create({
      data: {
        projectId,
        contractorId,
        trade: "محارة",
        basis: "PER_UNIT",
        agreedRate: "120.0000",
        createdById: manager.userId,
      },
    });
  });

  it("only owner/manager assign; the assignee must work the site", async () => {
    expect(
      (await status(tasks.createTask(eng, { projectId, assigneeId: engId, workDate: today, title: "x" }))).status,
    ).toBe(403);
    expect(
      (await status(tasks.createTask(manager, { projectId, assigneeId: other.userId, workDate: today, title: "x" })))
        .code,
    ).toBe("VALIDATION");
    const sk = await buildUser(db, { role: "STOREKEEPER" });
    expect(
      (await tasks.createTask(owner, { projectId, assigneeId: sk.id, workDate: today, title: "جرد الأسمنت" })).taskId,
    ).toBeTruthy();
    expect(
      (
        await status(
          tasks.createTask(manager, {
            projectId,
            assigneeId: engId,
            workDate: today,
            title: "x",
            contractorId: randomUUID(),
          }),
        )
      ).code,
    ).toBe("VALIDATION");
  });

  it("field: tasks only after check-in; a photo is required; repeating the same op is a replay", async () => {
    const t = await newTask({ expectedQty: "40", contractorId });
    const mutation = () => ({ clientMutationId: randomUUID() });
    expect((await status(tasks.fieldTask(eng, t, { op: "start", ...mutation() }))).code).toBe("NOT_CHECKED_IN");
    expect((await fieldTasksToday(eng)).sites).toHaveLength(0);
    await session(engId, projectId);
    const today1 = await fieldTasksToday(eng);
    expect(today1.sites[0]!.tasks.map((x) => x.id)).toContain(t);
    // someone else's task looks like it does not exist
    expect((await status(tasks.fieldTask(other, t, { op: "start", ...mutation() }))).status).toBe(404);
    expect((await tasks.fieldTask(eng, t, { op: "start", ...mutation() })).status).toBe("IN_PROGRESS");
    expect((await tasks.fieldTask(eng, t, { op: "start", ...mutation() })).replay).toBe(true);
    expect((await status(tasks.fieldTask(eng, t, { op: "complete", doneQty: "40", ...mutation() }))).code).toBe(
      "VALIDATION",
    );
    const p = await photo(eng, projectId);
    // a photo still in the outbox (unknown mutation id) is a retryable conflict
    expect(
      (await status(tasks.fieldTask(eng, t, { op: "complete", photoMutationIds: [randomUUID()], ...mutation() }))).code,
    ).toBe("PHOTO_NOT_UPLOADED");
    const done = await tasks.fieldTask(eng, t, {
      op: "complete",
      doneQty: "40",
      photoMutationIds: [p.cmid],
      ...mutation(),
    });
    expect(done).toMatchObject({ status: "DONE", replay: false });
    expect((await tasks.fieldTask(eng, t, { op: "complete", photoMutationIds: [p.cmid], ...mutation() })).replay).toBe(
      true,
    );
    expect((await db.mediaAsset.findUniqueOrThrow({ where: { id: p.id } })).taskId).toBe(t);
    // a photo of another site never lands on this task
    await session(other.userId, project2);
    const foreign = await photo(other, project2);
    const t2 = await newTask({ title: "دهان" });
    expect(
      (await status(tasks.fieldTask(eng, t2, { op: "complete", photoIds: [foreign.id], ...mutation() }))).code,
    ).toBe("VALIDATION");
    // block needs a reason (schema), then the reason is kept
    expect((await status(tasks.fieldTask(eng, t2, { op: "block", reason: "", ...mutation() }))).status).toBe(422);
    expect((await tasks.fieldTask(eng, t2, { op: "block", reason: "الأسمنت ماوصلش", ...mutation() })).status).toBe(
      "BLOCKED",
    );
  });

  it("recurring templates create one task per engineer and day, even when generated concurrently", async () => {
    const tpl = await tasks.createTemplate(manager, {
      projectId,
      title: "تنظيف الموقع",
      recurrence: "DAILY",
      startsOn: addDays(today, -1),
    });
    const runs = await Promise.all([1, 2, 3].map(() => tasks.generateRecurring(today, projectId)));
    expect(runs.reduce((a, r) => a + r.created, 0)).toBe(1);
    expect(await db.task.count({ where: { templateId: tpl.templateId, workDate: asDbDate(today) } })).toBe(1);
    await tasks.setTemplateActive(manager, tpl.templateId, false);
    expect((await tasks.generateRecurring(addDays(today, 1), projectId)).created).toBe(0);
  });

  it("report: links the day's tasks and photos, flags blocked work, edits before review, freezes after", async () => {
    expect(
      (await status(reports.submitReport(eng, { projectId, incomplete: true, clientMutationId: randomUUID() }))).status,
    ).toBe(422);
    const p = await photo(eng, projectId);
    const r = await reports.submitReport(eng, {
      projectId,
      summary: "خلصنا محارة الصالة",
      workersCount: 6,
      photoMutationIds: [p.cmid],
      clientMutationId: randomUUID(),
    });
    expect(r.flags).toContain("BLOCKED_TASK");
    const linked = await db.task.count({ where: { dailyReportId: r.reportId } });
    expect(linked).toBeGreaterThanOrEqual(3);
    // an edit keeps one report per site/author/day
    const again = await reports.submitReport(eng, { projectId, summary: "تعديل", clientMutationId: randomUUID() });
    expect(again.reportId).toBe(r.reportId);
    // reject needs a comment; the author cannot review; an engineer cannot review
    expect((await status(reports.reviewReport(manager, { reportId: r.reportId, decision: "REJECT" }))).status).toBe(
      422,
    );
    expect((await status(reports.reviewReport(eng, { reportId: r.reportId, decision: "ACCEPT" }))).status).toBe(403);
    await reports.reviewReport(manager, { reportId: r.reportId, decision: "ACCEPT", clientNote: "خلصنا محارة الصالة" });
    // Q6: contractor evidence only from the accepted report
    const logs = await db.contractorWorkLog.findMany({ where: { contractorId } });
    expect(logs.map((l) => l.qtyDone?.toString())).toEqual(["40"]);
    // frozen: the report, its tasks, a second review
    expect(
      (await status(reports.reviewReport(owner, { reportId: r.reportId, decision: "REJECT", comment: "x" }))).code,
    ).toBe("REPORT_REVIEWED");
    await expect(db.dailyReport.update({ where: { id: r.reportId }, data: { summary: "x" } })).rejects.toThrow(
      /immutable/,
    );
    const anyTask = await db.task.findFirstOrThrow({ where: { dailyReportId: r.reportId } });
    await expect(db.task.update({ where: { id: anyTask.id }, data: { title: "x" } })).rejects.toThrow(/immutable/);
    await expect(db.contractorWorkLog.delete({ where: { id: logs[0]!.id } })).rejects.toThrow(/immutable/);
    expect((await status(reports.submitReport(eng, { projectId, clientMutationId: randomUUID() }))).code).toBe(
      "REPORT_REVIEWED",
    );
  });

  it("a worked day without a report becomes MISSING at 02:00; it can be written late; payroll reads MISSING + REJECTED", async () => {
    const yesterday = addDays(today, -1);
    await session(engId, projectId, yesterday, false);
    const at2 = cairoTimeToUtc(today, "02:00");
    const r1 = await reports.markMissing(at2);
    expect(r1.created).toBeGreaterThanOrEqual(1);
    expect((await reports.markMissing(at2)).created).toBe(0);
    const missing = await db.dailyReport.findUniqueOrThrow({
      where: { projectId_authorId_workDate: { projectId, authorId: engId, workDate: asDbDate(yesterday) } },
    });
    expect(missing.status).toBe("MISSING");
    expect(await reports.reportsForPayroll(engId, yesterday, yesterday)).toHaveLength(1);
    // the author writes it within the late window → SUBMITTED, late (flagged)
    const late = await reports.submitReport(eng, {
      projectId,
      workDate: yesterday,
      summary: "اتأخرت",
      clientMutationId: randomUUID(),
    });
    expect(late.reportId).toBe(missing.id);
    expect(late.flags).toContain("LATE");
    expect(await reports.reportsForPayroll(engId, yesterday, yesterday)).toHaveLength(0);
    // a rejected report is a payroll input again
    await reports.reviewReport(manager, {
      reportId: late.reportId,
      decision: "REJECT",
      comment: "السباكة مش خلصانة في الصورة",
    });
    expect((await reports.reportsForPayroll(engId, yesterday, yesterday))[0]).toMatchObject({ status: "REJECTED" });
    // too old to write
    expect(
      (
        await status(
          reports.submitReport(eng, { projectId, workDate: addDays(today, -5), clientMutationId: randomUUID() }),
        )
      ).code,
    ).toBe("VALIDATION");
  });

  it("bulk accept skips flagged reports", async () => {
    const d = addDays(today, -2);
    await session(other.userId, project2, d, false);
    const clean = await reports.submitReport(other, {
      projectId: project2,
      workDate: d,
      summary: "تمام",
      clientMutationId: randomUUID(),
    });
    // written late → flagged LATE → skipped by bulk accept
    const r = await reports.bulkAccept(manager, { reportIds: [clean.reportId] });
    expect(r).toEqual({ accepted: 0, skipped: 1 });
  });

  it("check-out needs today's report for site engineers (REPORT_REQUIRED before any evidence)", async () => {
    const eng2 = await buildUser(db, { role: "SITE_ENGINEER" });
    await db.projectMember.create({ data: { projectId: project2, userId: eng2.id, role: "SITE_ENGINEER" } });
    const ctx: Ctx = { userId: eng2.id, role: "SITE_ENGINEER", projectIds: [project2] };
    await session(eng2.id, project2);
    expect((await status(attendance.issueChallenge(ctx, { projectId: project2, kind: "CHECK_OUT" }))).code).toBe(
      "REPORT_REQUIRED",
    );
    await reports.submitReport(ctx, {
      projectId: project2,
      incomplete: true,
      incompleteReason: "مالحقتش عشان المية قطعت",
      clientMutationId: randomUUID(),
    });
    expect((await attendance.issueChallenge(ctx, { projectId: project2, kind: "CHECK_OUT" })).nonce).toBeTruthy();
  });

  it("review findings: late tasks join the open report; delayed duplicates never undo; flags are fresh at bulk accept", async () => {
    const eng3Id = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    await db.projectMember.create({ data: { projectId, userId: eng3Id, role: "SITE_ENGINEER" } });
    const e3: Ctx = { userId: eng3Id, role: "SITE_ENGINEER", projectIds: [projectId] };
    const day = addDays(today, -1);
    await session(eng3Id, projectId, day, false);
    const first = await reports.submitReport(e3, {
      projectId,
      workDate: day,
      summary: "تمام",
      clientMutationId: randomUUID(),
    });
    // a contractor task (day rate: no quantity) added after the report was written joins it
    const late = (
      await tasks.createTask(manager, {
        projectId,
        assigneeId: eng3Id,
        workDate: day,
        title: "يومية مقاول",
        contractorId,
      })
    ).taskId;
    expect((await db.task.findUniqueOrThrow({ where: { id: late } })).dailyReportId).toBe(first.reportId);
    const p = await photo(e3, projectId);
    const cm = randomUUID();
    await tasks.fieldTask(e3, late, { op: "complete", photoMutationIds: [p.cmid], clientMutationId: cm });
    // the same delivery again, and a delayed "start" sent before the completion: both are replays
    expect(
      (await tasks.fieldTask(e3, late, { op: "complete", photoMutationIds: [p.cmid], clientMutationId: cm })).replay,
    ).toBe(true);
    expect((await tasks.fieldTask(e3, late, { op: "start", clientMutationId: randomUUID() })).replay).toBe(true);
    expect((await db.task.findUniqueOrThrow({ where: { id: late } })).status).toBe("DONE");
    // a task blocked after submission flags the report: bulk accept skips it
    const blocked = (
      await tasks.createTask(manager, { projectId, assigneeId: eng3Id, workDate: day, title: "سيراميك" })
    ).taskId;
    await tasks.fieldTask(e3, blocked, { op: "block", reason: "البلاط ماوصلش", clientMutationId: randomUUID() });
    const flagged = await db.dailyReport.findUniqueOrThrow({ where: { id: first.reportId } });
    expect(flagged.flags).toContain("BLOCKED_TASK");
    expect(await reports.bulkAccept(manager, { reportIds: [first.reportId] })).toEqual({ accepted: 0, skipped: 1 });
    await reports.reviewReport(manager, { reportId: first.reportId, decision: "ACCEPT" });
    // the day-rate task left evidence without a quantity
    const log = await db.contractorWorkLog.findUniqueOrThrow({ where: { taskId: late } });
    expect(log.qtyDone).toBeNull();
    // a reviewed day takes no new tasks
    expect(
      (await status(tasks.createTask(manager, { projectId, assigneeId: eng3Id, workDate: day, title: "متأخر" }))).code,
    ).toBe("REPORT_REVIEWED");
  });

  it("a late (missing) report keeps its first mutation id: a replay changes nothing", async () => {
    const eng4Id = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    await db.projectMember.create({ data: { projectId, userId: eng4Id, role: "SITE_ENGINEER" } });
    const e4: Ctx = { userId: eng4Id, role: "SITE_ENGINEER", projectIds: [projectId] };
    const day = addDays(today, -1);
    await session(eng4Id, projectId, day, false);
    await reports.markMissing(cairoTimeToUtc(today, "02:00"));
    const cm = randomUUID();
    const a = await reports.submitReport(e4, { projectId, workDate: day, summary: "اتأخرت", clientMutationId: cm });
    const b = await reports.submitReport(e4, { projectId, workDate: day, summary: "اتأخرت", clientMutationId: cm });
    expect(b).toMatchObject({ reportId: a.reportId, replay: true });
    expect(await db.auditLog.count({ where: { action: "report.submit", entityId: a.reportId } })).toBe(1);
  });

  it("DB: nothing joins a reviewed report; work logs must match an accepted done task", async () => {
    const reviewed = await db.dailyReport.findFirstOrThrow({ where: { status: "ACCEPTED", projectId } });
    await expect(
      db.task.create({
        data: {
          projectId,
          assigneeId: reviewed.authorId,
          workDate: reviewed.workDate,
          title: "x",
          createdById: manager.userId,
          dailyReportId: reviewed.id,
        },
      }),
    ).rejects.toThrow(/immutable/);
    const open = await db.task.findFirstOrThrow({ where: { projectId, status: "TODO" } });
    await expect(
      db.contractorWorkLog.create({
        data: { projectId, contractorId, workDate: open.workDate, taskId: open.id, createdById: manager.userId },
      }),
    ).rejects.toThrow(/immutable/);
  });

  it("DB: tasks are never deleted; reports start submitted/incomplete/missing and keep their site, author and day", async () => {
    const t = await newTask({ title: "تركيب", workDate: addDays(today, 3) }); // today's report is reviewed by now
    await expect(db.task.delete({ where: { id: t } })).rejects.toThrow(/immutable/);
    await expect(
      db.dailyReport.create({
        data: {
          projectId,
          authorId: engId,
          workDate: asDbDate(addDays(today, -20)),
          status: "ACCEPTED",
          reviewedById: manager.userId,
          reviewedAt: new Date(),
        },
      }),
    ).rejects.toThrow();
    await expect(
      db.task.create({
        data: {
          projectId,
          assigneeId: engId,
          workDate: asDbDate(today),
          title: "x",
          status: "BLOCKED",
          createdById: manager.userId,
        },
      }),
    ).rejects.toThrow();
  });
});
