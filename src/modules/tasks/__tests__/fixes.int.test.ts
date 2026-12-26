/** Second-review fixes: a cancelled template task never breaks "today"; an on-time report stays on time. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import * as reports from "@/modules/reports/service";
import { fieldTasksToday } from "../repo";
import * as tasks from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return toProblem(e).body.code;
  }
};

describe("tasks and reports: second review (real Postgres)", () => {
  let manager: Ctx;
  const today = todayCairo();

  /** A site of its own with one engineer checked in on `workDate`. */
  const site = async (workDate = today) => {
    const id = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    const p = await buildProject(db, { members: [{ userId: id, role: "SITE_ENGINEER" }] });
    const eng: Ctx = { userId: id, role: "SITE_ENGINEER", projectIds: [p.project.id] };
    await db.attendanceSession.create({
      data: {
        userId: id,
        projectId: p.project.id,
        workDate: asDbDate(workDate),
        checkInAt: cairoTimeToUtc(workDate, "08:00"),
        checkInLat: "30.1",
        checkInLng: "31.6",
        checkInAccuracy: 8,
        checkInDistance: 0,
      },
    });
    return { eng, projectId: p.project.id };
  };
  const templated = async (projectId: string, engId: string) => {
    const tpl = await tasks.createTemplate(manager, {
      projectId,
      assigneeId: engId,
      title: "تنظيف الموقع",
      recurrence: "DAILY",
      startsOn: today,
    });
    await tasks.generateRecurring(today, projectId);
    const t = await db.task.findFirstOrThrow({ where: { templateId: tpl.templateId } });
    return { templateId: tpl.templateId, task: t };
  };
  const send = (eng: Ctx, projectId: string, extra: Record<string, unknown> = {}) =>
    reports.submitReport(eng, { projectId, summary: "تمام", clientMutationId: randomUUID(), ...extra });
  const readsToday = async (eng: Ctx) => expect((await fieldTasksToday(eng)).sites.length).toBe(1);

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  });

  it("today still loads after a template task is cancelled and the report sent", async () => {
    const { eng, projectId } = await site();
    const { task } = await templated(projectId, eng.userId);
    await tasks.cancelTask(manager, { taskId: task.id, reason: "مش محتاجينها" });
    await send(eng, projectId);
    await readsToday(eng);
    expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).dailyReportId).toBeNull();
  });

  it("and after it is moved to tomorrow", async () => {
    const { eng, projectId } = await site();
    const { task } = await templated(projectId, eng.userId);
    await tasks.moveToTomorrow(manager, { taskId: task.id });
    await send(eng, projectId);
    await readsToday(eng);
  });

  it("and after its assignee changes", async () => {
    const { eng, projectId } = await site();
    const { task } = await templated(projectId, eng.userId);
    const other = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
    await db.projectMember.create({ data: { projectId, userId: other, role: "SITE_ENGINEER" } });
    await tasks.updateTask(manager, {
      taskId: task.id,
      assigneeId: other,
      workDate: today,
      title: task.title,
    });
    await send(eng, projectId);
    await readsToday(eng);
  });

  it("a report sent on time stays on time when edited the next day; a first late sending is late", async () => {
    const yesterday = addDays(today, -1);
    const { eng, projectId } = await site(yesterday);
    const onTime = await db.dailyReport.create({
      data: {
        projectId,
        authorId: eng.userId,
        workDate: asDbDate(yesterday),
        status: "SUBMITTED",
        submittedAt: cairoTimeToUtc(yesterday, "17:00"),
      },
    });
    const r = await send(eng, projectId, { workDate: yesterday, summary: "زودت صورة" });
    expect(r.reportId).toBe(onTime.id);
    expect(r.flags).not.toContain("LATE");
    expect((await db.dailyReport.findUniqueOrThrow({ where: { id: onTime.id } })).isLate).toBe(false);

    const late = await site(yesterday);
    const first = await send(late.eng, late.projectId, { workDate: yesterday });
    expect(first.flags).toContain("LATE");
  });

  it("a site that is not running takes no tasks, but its tasks can be cancelled and a template stopped", async () => {
    const { eng, projectId } = await site();
    const { task, templateId } = await templated(projectId, eng.userId);
    await db.project.update({ where: { id: projectId }, data: { status: "ON_HOLD" } });
    const input = { projectId, assigneeId: eng.userId, workDate: today, title: "x" };
    expect(await code(tasks.createTask(manager, input))).toBe("PROJECT_NOT_ACTIVE");
    expect(await code(tasks.moveToTomorrow(manager, { taskId: task.id }))).toBe("PROJECT_NOT_ACTIVE");
    expect(await code(tasks.cancelTask(manager, { taskId: task.id, reason: "المشروع وقف" }))).toBe("OK");
    expect(await code(tasks.setTemplateActive(manager, templateId, false))).toBe("OK");
  });

  it("recurring tasks skip people who were switched off, changed role or left; a leaver's template goes to the site", async () => {
    const { eng, projectId } = await site();
    const member = async () => {
      const id = (await buildUser(db, { role: "SITE_ENGINEER" })).id;
      await db.projectMember.create({ data: { projectId, userId: id, role: "SITE_ENGINEER" } });
      return id;
    };
    const [banned, moved, left] = [await member(), await member(), await member()];
    const make = async (assigneeId: string | null, title: string) =>
      (await tasks.createTemplate(manager, { projectId, assigneeId, title, recurrence: "DAILY", startsOn: today }))
        .templateId;
    const forSite = await make(null, "نظافة الموقع");
    const forLeaver = await make(left, "جرد المخزن");
    await db.user.update({ where: { id: banned }, data: { banned: true } });
    await db.user.update({ where: { id: moved }, data: { role: "DESIGNER" } });
    await db.employee.create({
      data: {
        userId: left,
        code: `EMP-T-${randomUUID().slice(0, 8)}`,
        fullName: "مهندس مشي",
        hireDate: new Date("2020-01-01"),
        endDate: asDbDate(addDays(today, -1)),
      },
    });
    await tasks.generateRecurring(today, projectId);
    const who = async (templateId: string) =>
      (await db.task.findMany({ where: { templateId } })).map((t) => t.assigneeId);
    expect(await who(forSite)).toEqual([eng.userId]);
    expect(await who(forLeaver)).toEqual([eng.userId]);
  });
});
