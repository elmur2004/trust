/** The phone side of attendance: devices per user, morning status and reminders, check-out from a paused site. */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { setPushSender } from "@/lib/push";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { uploadImage } from "@/modules/media/service";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { morningReminder } from "../jobs";
import { attendanceBoard, fieldToday, morningSites } from "../repo";
import * as svc from "../service";

const jpeg = async () =>
  sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: "#888",
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })
    .jpeg()
    .toBuffer();
const photos = async () => ({
  selfie: { data: await jpeg(), mime: "image/jpeg" },
  site: { data: await jpeg(), mime: "image/jpeg" },
});
const at = (lat: number, lng: number) =>
  [0, 1, 2].map((k) => ({ lat: lat + k * 1e-6, lng, accuracy: 8 + k, timestamp: Date.now() - 1000 - k }));
const weekday = (ymd: string) => asDbDate(ymd).getUTCDay();

/** A site engineer with an employee file and a schedule without weekends. */
async function engineer(projectIds: string[], weekendDays: number[] = []) {
  const user = await buildUser(db, { role: "SITE_ENGINEER" });
  const schedule = await db.workSchedule.create({
    data: { name: `م ${randomUUID().slice(0, 6)}`, startTime: "00:00", endTime: "23:58", weekendDays },
  });
  const employee = await db.employee.create({
    data: {
      userId: user.id,
      code: `EMP-P-${randomUUID().slice(0, 6)}`,
      fullName: "مهندس موبايل",
      hireDate: new Date("2026-01-01"),
      scheduleId: schedule.id,
    },
  });
  for (const projectId of projectIds)
    await db.projectMember.create({ data: { projectId, userId: user.id, role: "SITE_ENGINEER" } });
  const ctx: Ctx = { userId: user.id, role: "SITE_ENGINEER", projectIds };
  return { ctx, userId: user.id, employeeId: employee.id };
}

describe("attendance on the phone (real Postgres)", () => {
  const pushed: string[] = [];
  let manager: Ctx;

  beforeAll(async () => {
    await db.setting.upsert({
      where: { key: "attendance.checkoutRequiresReport" },
      update: { value: false },
      create: { key: "attendance.checkoutRequiresReport", value: false },
    });
    setPushSender(async (sub) => {
      pushed.push(sub.endpoint);
      return { statusCode: 201 };
    });
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
  });
  afterAll(() => setPushSender(null));

  it("the device belongs to the user: the same phone gives each person their own, a revoked one is replaced", async () => {
    const a = await engineer([]);
    const b = await engineer([]);
    const mineA = await svc.registerDevice(a.ctx, { label: "موبايل" });
    expect(mineA.approved).toBe(true);
    // the same browser again: no new row
    expect(await svc.registerDevice(a.ctx, { known: [mineA.deviceId] })).toEqual(mineA);
    // somebody else signs in on that phone
    const mineB = await svc.registerDevice(b.ctx, { known: [mineA.deviceId] });
    expect(mineB.deviceId).not.toBe(mineA.deviceId);
    // and the first person comes back: still their own device
    expect((await svc.registerDevice(a.ctx, { known: [mineB.deviceId, mineA.deviceId] })).deviceId).toBe(
      mineA.deviceId,
    );
    expect(await db.device.count({ where: { userId: a.userId } })).toBe(1);
    // the office revokes it: the phone gets a new one, which waits for approval
    await db.device.update({ where: { id: mineA.deviceId }, data: { revokedAt: new Date(), approved: false } });
    const again = await svc.registerDevice(a.ctx, { known: [mineA.deviceId] });
    expect(again.deviceId).not.toBe(mineA.deviceId);
    expect(again.approved).toBe(false);
  });

  it("check-out still works when the site was put on hold during the day; check-in does not", async () => {
    const { project } = await buildProject(db);
    const e = await engineer([project.id]);
    const send = async (kind: "CHECK_IN" | "CHECK_OUT") => {
      const { nonce } = await svc.issueChallenge(e.ctx, { projectId: project.id, kind });
      const input = {
        nonce,
        projectId: project.id,
        samples: at(30.1, 31.6),
        clientMutationId: randomUUID(),
      };
      const meta = { receivedAt: new Date() };
      return kind === "CHECK_IN"
        ? svc.checkIn(e.ctx, input, await photos(), meta)
        : svc.checkOut(e.ctx, input, await photos(), meta);
    };
    expect((await send("CHECK_IN")).outcome).not.toBe("REJECTED");
    await db.project.update({ where: { id: project.id }, data: { status: "ON_HOLD" } });
    expect((await send("CHECK_OUT")).outcome).not.toBe("REJECTED");
    expect(await db.attendanceSession.count({ where: { userId: e.userId, checkOutAt: null } })).toBe(0);
    await expect(svc.issueChallenge(e.ctx, { projectId: project.id, kind: "CHECK_IN" })).rejects.toThrow();
  });

  it("no morning reminder on a weekend, a holiday or a leave day", async () => {
    await db.project.updateMany({ data: { status: "ON_HOLD" } });
    const { project } = await buildProject(db);
    const today = todayCairo();
    const working = await engineer([project.id]);
    const weekend = await engineer([project.id], [weekday(today)]);
    const away = await engineer([project.id]);
    await db.leaveRecord.create({
      data: {
        employeeId: away.employeeId,
        from: asDbDate(today),
        to: asDbDate(today),
        type: "ANNUAL",
        createdById: manager.userId,
      },
    });
    for (const e of [working, weekend, away])
      await db.pushSubscription.create({
        data: {
          userId: e.userId,
          endpoint: `https://fcm.googleapis.com/${e.userId}`,
          p256dh: "p".repeat(20),
          auth: "aaaa",
        },
      });
    const now = cairoTimeToUtc(today, "06:55");
    pushed.length = 0;
    await morningReminder(now);
    expect(pushed).toEqual([`https://fcm.googleapis.com/${working.userId}`]);
    const holiday = await db.holiday.create({ data: { date: asDbDate(today), name: "إجازة" } });
    pushed.length = 0;
    await morningReminder(now);
    expect(pushed).toEqual([]);
    await db.holiday.delete({ where: { id: holiday.id } });
  });

  it("a status written yesterday and delivered today is filed under yesterday, late; older ones are refused", async () => {
    const { project } = await buildProject(db);
    const e = await engineer([project.id]);
    const today = todayCairo();
    const yesterday = addDays(today, -1);
    const post = (capturedAt: Date, note: string) =>
      svc.postMorningStatus(e.ctx, {
        projectId: project.id,
        status: "NO_WORK_TODAY",
        note,
        clientMutationId: randomUUID(),
        capturedAt: capturedAt.toISOString(),
      });
    const rows = () =>
      db.morningStatus.findMany({
        where: { projectId: project.id },
        select: { workDate: true, late: true, note: true },
        orderBy: { workDate: "asc" },
      });

    await post(cairoTimeToUtc(yesterday, "07:10"), "امبارح");
    expect(await rows()).toEqual([{ workDate: asDbDate(yesterday), late: true, note: "امبارح" }]);

    await expect(post(cairoTimeToUtc(addDays(today, -2), "07:10"), "أول امبارح")).rejects.toMatchObject({
      details: [{ message: "MORNING_TOO_OLD" }],
    });
    expect(await rows()).toHaveLength(1);

    // a phone clock ahead of the server is not believed: the day is the server's
    await post(new Date(Date.now() + 36 * 3600_000), "من المستقبل");
    expect((await rows()).map((r) => r.workDate)).toEqual([asDbDate(yesterday), asDbDate(today)]);
  });

  it("a storekeeper is offered the morning status only for sites they belong to", async () => {
    const mine = (await buildProject(db)).project;
    const other = (await buildProject(db)).project;
    const user = await buildUser(db, { role: "STOREKEEPER" });
    await db.projectMember.create({ data: { projectId: mine.id, userId: user.id, role: "STOREKEEPER" } });
    const keeper: Ctx = { userId: user.id, role: "STOREKEEPER" };
    const ids = (await morningSites(keeper)).map((s) => s.id);
    expect(ids).toEqual([mine.id]);
    const today = await fieldToday(keeper);
    expect(today.sites.find((s) => s.id === mine.id)?.mayPostMorning).toBe(true);
    expect(today.sites.find((s) => s.id === other.id)?.mayPostMorning).toBe(false);
  });

  it("the board shows every active site with its photos, the time posted and the late mark", async () => {
    const posted = (await buildProject(db)).project;
    const silent = (await buildProject(db)).project;
    const e = await engineer([posted.id, silent.id]);
    const today = todayCairo();
    // two photos: one known by its id, one still only by the key the phone queued it with
    const first = await uploadImage(e.ctx, {
      kind: "PHOTO",
      projectId: posted.id,
      data: await jpeg(),
      mime: "image/jpeg",
    });
    const queued = randomUUID();
    const second = await uploadImage(e.ctx, {
      kind: "PHOTO",
      projectId: posted.id,
      data: await jpeg(),
      mime: "image/jpeg",
      clientMutationId: queued,
    });
    await db.setting.upsert({
      where: { key: "attendance.morningWindow" },
      update: { value: { from: "00:00", to: "00:00" } },
      create: { key: "attendance.morningWindow", value: { from: "00:00", to: "00:00" } },
    });
    await svc.postMorningStatus(e.ctx, {
      projectId: posted.id,
      status: "RUNNING",
      mediaIds: [first.mediaId],
      mediaRefs: [queued],
    });
    const board = await attendanceBoard(manager, today);
    const site = board.sites.find((s) => s.id === posted.id)!;
    expect(site.morning).toMatchObject({ status: "RUNNING", late: true });
    expect(site.morning!.postedAt).toBeTruthy();
    expect([...site.morning!.photos].sort()).toEqual([first.mediaId, second.mediaId].sort());
    expect(board.sites.find((s) => s.id === silent.id)!.morning).toBeNull();
    expect(addDays(today, 0)).toBe(board.workDate);
  });
});
