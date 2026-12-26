/** The morning jobs: only people still working on the site, once a day, at the times the Settings window gives. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setPushSender } from "@/lib/push";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { morningBoard, morningReminder } from "../jobs";

/** Each test takes its own days: what was posted once stays posted. */
const day = (n: number) => addDays(todayCairo(), 20 + n);
const at = (d: string, time: string) => cairoTimeToUtc(d, time);

let managerId: string;
let scheduleId: string;
let siteId: string;
let emptiedSiteId: string;
let here: string;
let noFile: string;
let gone: string[];

async function engineer(projectId: string, x: { banned?: boolean; role?: string; endDate?: string; file?: boolean }) {
  const u = await buildUser(db, { role: "SITE_ENGINEER" });
  await db.projectMember.create({ data: { projectId, userId: u.id, role: "SITE_ENGINEER" } });
  if (x.banned || x.role) await db.user.update({ where: { id: u.id }, data: { banned: x.banned, role: x.role } });
  if (x.file !== false)
    await db.employee.create({
      data: {
        userId: u.id,
        code: `EMP-J-${randomUUID().slice(0, 8)}`,
        fullName: "مهندس",
        hireDate: new Date("2020-01-01"),
        endDate: x.endDate ? asDbDate(x.endDate) : null,
        scheduleId,
      },
    });
  return u.id;
}

const reminded = async (d: string) =>
  (
    await db.notification.findMany({
      where: { type: "attendance.morning-reminder", data: { path: ["workDate"], equals: d } },
      select: { userId: true },
    })
  )
    .map((n) => n.userId)
    .sort();
const boards = (d: string) =>
  db.notification.findMany({
    where: { userId: managerId, type: "attendance.morning-board", data: { path: ["workDate"], equals: d } },
  });
const silentFor = async (d: string) =>
  (
    await db.attendanceException.findMany({
      where: { kind: "SILENT_SITE", workDate: asDbDate(d) },
      select: { employee: { select: { userId: true } } },
    })
  ).map((x) => x.employee.userId);

beforeAll(async () => {
  setPushSender(async () => ({ statusCode: 201 }));
  managerId = (await buildUser(db, { role: "MANAGER" })).id;
  scheduleId = (
    await db.workSchedule.create({
      data: { name: "دوام الصبح", startTime: "09:00", endTime: "17:00", weekendDays: [] },
    })
  ).id;
  siteId = (await buildProject(db)).project.id;
  emptiedSiteId = (await buildProject(db)).project.id;
  here = await engineer(siteId, {});
  noFile = await engineer(siteId, { file: false });
  const left = addDays(todayCairo(), -1);
  gone = [
    await engineer(siteId, { banned: true }),
    await engineer(siteId, { role: "DESIGNER" }),
    await engineer(siteId, { endDate: left }),
    await engineer(emptiedSiteId, { endDate: left }),
    await engineer(emptiedSiteId, { banned: true, file: false }),
  ];
});

describe("morning jobs", () => {
  it("leave out people who were switched off, changed role or left; the emptied site is still silent", async () => {
    const d = day(0);
    await morningReminder(at(d, "06:55"));
    expect(await reminded(d)).toEqual([here, noFile].sort());
    const r = await morningBoard(at(d, "07:35"));
    expect(r.silent).toBe(2);
    expect(await silentFor(d)).toEqual([here]);
    for (const userId of gone) expect(await silentFor(d)).not.toContain(userId);
    expect((await boards(d))[0]!.title).toContain("2 ساكتة");
  });

  it("running twice, also at the same moment, notifies once", async () => {
    const d = day(1);
    await Promise.all([morningReminder(at(d, "06:55")), morningReminder(at(d, "06:55"))]);
    await morningReminder(at(d, "07:00"));
    expect(await reminded(d)).toEqual([here, noFile].sort());
    await Promise.all([morningBoard(at(d, "07:35")), morningBoard(at(d, "07:35"))]);
    await morningBoard(at(d, "07:40"));
    expect(await boards(d)).toHaveLength(1);
    expect(await silentFor(d)).toEqual([here]);
  });

  it("window moved to 08:00-09:00: nothing at 07:35, the board at 09:05", async () => {
    const d = day(2);
    await db.setting.upsert({
      where: { key: "attendance.morningWindow" },
      create: { key: "attendance.morningWindow", value: { from: "08:00", to: "09:00" } },
      update: { value: { from: "08:00", to: "09:00" } },
    });
    await morningReminder(at(d, "06:55"));
    await morningBoard(at(d, "07:35"));
    expect(await reminded(d)).toEqual([]);
    expect(await boards(d)).toHaveLength(0);
    expect(await silentFor(d)).toEqual([]);
    await morningReminder(at(d, "07:55"));
    expect(await reminded(d)).toHaveLength(2);
    await morningBoard(at(d, "09:05"));
    expect(await boards(d)).toHaveLength(1);
    await db.setting.delete({ where: { key: "attendance.morningWindow" } });
  });
});
