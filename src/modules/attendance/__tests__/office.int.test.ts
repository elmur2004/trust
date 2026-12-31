/** The office side of attendance: leave and missions, days corrected by hand, devices, month, fingerprint file. */
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { setPushSender } from "@/lib/push";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { createEmployee, updateEmployee } from "@/modules/employees/service";
import { createRun } from "@/modules/payroll/service";
import { addHoliday, removeHoliday, saveSchedule } from "@/modules/settings/calendar";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { monthSheetXlsx } from "../export";
import { commitFingerprint, previewFingerprint } from "../fingerprint";
import { morningBoard } from "../jobs";
import * as office from "../office";
import { expirePing, sendPing } from "../pings";
import { dayDetail, employeeDevices, employeeLeaves, exceptionsQueue, monthSheet } from "../repo";
import { weekdayOf } from "../rules";
import * as svc from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK" };
  } catch (e) {
    const x = toProblem(e);
    return { status: x.status, code: x.body.code };
  }
};

const photo = async () => ({
  data: await sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: "#888",
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })
    .jpeg()
    .toBuffer(),
  mime: "image/jpeg",
});

const SITE = { lat: 30.1, lng: 31.6 };
const samples = (at = Date.now()) =>
  [0, 1, 2, 3, 4].map((k) => ({
    lat: SITE.lat + k * 1e-6,
    lng: SITE.lng + k * 1e-6,
    accuracy: 8 + k,
    timestamp: at - 2000 - k * 500,
  }));

describe("attendance office (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let accountant: Ctx;
  let engUser: { id: string };
  let eng: Ctx;
  let engEmployee: string;
  let projectId: string;
  let officeSchedule: string;

  const schedule = (weekendDays: number[] = []) =>
    db.workSchedule.create({
      data: {
        name: `دوام ${randomUUID().slice(0, 6)}`,
        startTime: "09:00",
        endTime: "17:00",
        graceMinutes: 15,
        weekendDays,
      },
    });
  const employee = (data: { fingerprintId?: string; scheduleId?: string; userId?: string } = {}) =>
    db.employee.create({
      data: {
        code: `EMP-O-${randomUUID().slice(0, 8)}`,
        fullName: "موظف مكتب",
        hireDate: new Date("2026-01-01"),
        scheduleId: data.scheduleId ?? officeSchedule,
        ...data,
      },
    });
  const dayOf = (employeeId: string, d: string) =>
    db.attendanceDay.findUnique({ where: { employeeId_workDate: { employeeId, workDate: asDbDate(d) } } });
  const openKinds = async (employeeId: string, d: string) =>
    (
      await db.attendanceException.findMany({
        where: { employeeId, workDate: asDbDate(d), status: "OPEN" },
        select: { kind: true },
      })
    )
      .map((x) => x.kind)
      .sort();
  const csv = (lines: string[], head = "AC-No,Time,State") => Buffer.from([head, ...lines].join("\n"));
  const ref = () => `5${Math.floor(Math.random() * 1e8)}`;
  /** An owner-approved payroll month: its days are final. */
  const approvedMonth = async (year: number, month: number) => {
    const mm = String(month).padStart(2, "0");
    const run = { id: (await createRun(accountant, { year, month })).runId };
    await db.$executeRawUnsafe(`ALTER TABLE "PayrollRun" DISABLE TRIGGER USER`);
    await db.$executeRawUnsafe(
      `UPDATE "PayrollRun" SET "status" = 'DISPUTE_WINDOW', "disputeWindowEndsAt" = now() + interval '1 day', "inputsHash" = 'x',
        "computedAt" = now(), "ownerApprovedById" = '${owner.userId}', "ownerApprovedAt" = now(),
        "accountantReviewedById" = '${owner.userId}', "accountantReviewedAt" = now(),
        "managerReviewedById" = '${owner.userId}', "managerReviewedAt" = now() WHERE "id" = '${run.id}'`,
    );
    await db.$executeRawUnsafe(`ALTER TABLE "PayrollRun" ENABLE TRIGGER USER`);
    return `${year}-${mm}-10`;
  };

  beforeAll(async () => {
    await db.setting.upsert({
      where: { key: "attendance.challengesPerMinute" },
      update: { value: 1000 },
      create: { key: "attendance.challengesPerMinute", value: 1000 },
    });
    setPushSender(async () => ({ statusCode: 201 }));
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    engUser = await buildUser(db, { role: "SITE_ENGINEER" });
    const p = await buildProject(db, { members: [{ userId: engUser.id, role: "SITE_ENGINEER" }] });
    projectId = p.project.id;
    eng = { userId: engUser.id, role: "SITE_ENGINEER", projectIds: [projectId] };
    await db.policyVersion.create({ data: { versionNo: 900, rules: [], createdById: owner.userId } });
    officeSchedule = (await schedule()).id;
    engEmployee = (await employee({ userId: engUser.id, scheduleId: (await schedule()).id })).id;
  });
  afterAll(() => setPushSender(null));

  it("leave: a range is recorded, the days are re-derived, and deleting it brings the absence back", async () => {
    const e = await employee({ fingerprintId: ref() });
    const d1 = addDays(todayCairo(), -6);
    const d2 = addDays(d1, 1);
    await commitFingerprint(manager, csv([`${e.fingerprintId},${addDays(d2, 1)} 09:00,C/In`]), "a.csv");
    await commitFingerprint(manager, csv([`999,${d1} 09:00,C/In`]), "b.csv");
    await db.$transaction(async (tx) => {
      const { deriveDayInTx } = await import("../core");
      for (const d of [d1, d2]) await deriveDayInTx(tx, e.id, d, { final: true });
    });
    expect(await openKinds(e.id, d1)).toEqual(["ABSENCE"]);

    expect((await status(office.addLeave(eng, { employeeId: e.id, from: d1, to: d2, type: "SICK" }))).status).toBe(403);
    expect((await status(office.addLeave(manager, { employeeId: e.id, from: d2, to: d1, type: "SICK" }))).status).toBe(
      422,
    );
    const { leaveId } = await office.addLeave(accountant, {
      employeeId: e.id,
      from: d1,
      to: d2,
      type: "UNPAID",
      note: "ظرف عائلي",
    });
    expect((await dayOf(e.id, d1))?.status).toBe("LEAVE");
    expect((await dayOf(e.id, d2))?.status).toBe("LEAVE");
    expect(await openKinds(e.id, d1)).toEqual([]);
    expect(await employeeLeaves(manager, e.id)).toMatchObject([{ id: leaveId, from: d1, to: d2, type: "UNPAID" }]);
    expect((await status(office.addLeave(manager, { employeeId: e.id, from: d2, to: d2, type: "ANNUAL" }))).code).toBe(
      "LEAVE_OVERLAP",
    );
    expect(await db.auditLog.count({ where: { action: "attendance.leave", entityId: leaveId } })).toBe(1);

    await office.deleteLeave(manager, { leaveId });
    expect((await dayOf(e.id, d1))?.status).toBe("ABSENT");
    expect(await openKinds(e.id, d1)).toEqual(["ABSENCE"]);
    expect(await db.auditLog.count({ where: { action: "attendance.leave.delete", entityId: leaveId } })).toBe(1);

    // a mission in the future shows on the sheet and leaves nothing behind when deleted
    const next = addDays(todayCairo(), 3);
    const m = await office.addLeave(manager, { employeeId: e.id, from: next, to: next, type: "MISSION" });
    expect((await dayOf(e.id, next))?.status).toBe("MISSION");
    await office.deleteLeave(manager, { leaveId: m.leaveId });
    expect(await dayOf(e.id, next)).toBeNull();
  });

  it("leave and manual days are refused in an approved payroll month, and nobody writes their own", async () => {
    const e = await employee();
    const locked = await approvedMonth(2026, 3);
    expect(
      (await status(office.addLeave(manager, { employeeId: e.id, from: locked, to: locked, type: "ANNUAL" }))).code,
    ).toBe("PAYROLL_DAY_LOCKED");
    const manual = { employeeId: e.id, workDate: locked, inTime: "09:00", outTime: "17:00", reason: "الجهاز عطلان" };
    expect((await status(office.saveManualDay(manager, manual))).code).toBe("PAYROLL_DAY_LOCKED");
    const mine = await employee({ userId: manager.userId });
    const d = addDays(todayCairo(), -2);
    expect((await status(office.addLeave(manager, { employeeId: mine.id, from: d, to: d, type: "SICK" }))).code).toBe(
      "OWN_ATTENDANCE",
    );
    expect((await status(office.saveManualDay(manager, { ...manual, employeeId: mine.id, workDate: d }))).code).toBe(
      "OWN_ATTENDANCE",
    );
    await office.addLeave(owner, { employeeId: mine.id, from: d, to: d, type: "SICK" });
  });

  it("a day is corrected by hand: it wins over the missing punch, shows who did it, and can be cancelled", async () => {
    const e = await employee({ fingerprintId: ref() });
    const d = addDays(todayCairo(), -4);
    await commitFingerprint(manager, csv([`${e.fingerprintId},${d} 09:00,C/In`]), "one.csv");
    expect(await openKinds(e.id, d)).toEqual(["MISSING_OUT"]);
    const input = { employeeId: e.id, workDate: d, inTime: "09:00", outTime: "17:30", reason: "نسي يبصم خروج" };
    expect((await status(office.saveManualDay(eng, input))).status).toBe(403);
    expect((await status(office.saveManualDay(manager, { ...input, outTime: "08:00" }))).status).toBe(422);
    expect((await status(office.saveManualDay(manager, { ...input, reason: " " }))).status).toBe(422);
    expect((await status(office.saveManualDay(manager, { ...input, workDate: addDays(todayCairo(), 1) }))).status).toBe(
      422,
    );
    const a = await office.saveManualDay(manager, input);
    expect(await dayOf(e.id, d)).toMatchObject({ status: "PRESENT", source: "MANUAL", workedMinutes: 510 });
    expect(await openKinds(e.id, d)).toEqual([]);
    // correcting the correction cancels the first one, never edits it
    const b = await office.saveManualDay(manager, { ...input, inTime: "10:00", reason: "وصل الساعة ١٠" });
    expect(await dayOf(e.id, d)).toMatchObject({ status: "LATE", lateMinutes: 60 });
    expect((await db.manualAttendance.findUniqueOrThrow({ where: { id: a.manualId } })).cancelledAt).not.toBeNull();

    const detail = await dayDetail(manager, e.id, d);
    expect(detail.manual).toMatchObject({ id: b.manualId, reason: "وصل الساعة ١٠" });
    expect(detail.manual?.by).toBeTruthy();
    expect(detail.punches).toHaveLength(1);
    const sheet = await monthSheet(manager, d.slice(0, 7));
    const cell = sheet.rows.find((r) => r.employee.id === e.id)!.days[Number(d.slice(8)) - 1]!;
    expect(cell.manualBy).toBeTruthy();

    expect((await status(office.cancelManualDay(manager, { manualId: b.manualId, reason: "" }))).status).toBe(422);
    await office.cancelManualDay(manager, { manualId: b.manualId, reason: "اتسجل غلط" });
    expect(await dayOf(e.id, d)).toMatchObject({ source: "FINGERPRINT", status: "INCOMPLETE" });
    expect(await openKinds(e.id, d)).toEqual(["MISSING_OUT"]);
    expect((await status(office.cancelManualDay(manager, { manualId: b.manualId, reason: "تاني" }))).status).toBe(409);
    expect(await db.auditLog.count({ where: { action: "attendance.manual.cancel", entityId: b.manualId } })).toBe(1);
  });

  it("HR chooses the leave type when an absence is resolved as leave", async () => {
    const e = await employee({ fingerprintId: ref() });
    const d = addDays(todayCairo(), -5);
    await db.$transaction(async (tx) => {
      const { deriveDayInTx } = await import("../core");
      await deriveDayInTx(tx, e.id, d, { final: true });
    });
    const x = await db.attendanceException.findFirstOrThrow({ where: { employeeId: e.id, kind: "ABSENCE" } });
    await svc.decideException(manager, { exceptionId: x.id, resolution: "LEAVE", leaveType: "SICK" });
    expect((await db.leaveRecord.findFirstOrThrow({ where: { sourceExceptionId: x.id } })).type).toBe("SICK");
  });

  it("devices: listed, approved and revoked by the office; a revoked phone loses push and frees a slot", async () => {
    const u = await buildUser(db, { role: "SITE_ENGINEER" });
    const me: Ctx = { userId: u.id, role: "SITE_ENGINEER", projectIds: [] };
    const e = await employee({ userId: u.id });
    const ids: string[] = [];
    for (let k = 0; k < 5; k++) ids.push((await svc.registerDevice(me, { label: `موبايل ${k}` })).deviceId);
    expect((await status(svc.registerDevice(me, {}))).code).toBe("TOO_MANY_DEVICES");
    await db.pushSubscription.create({
      data: {
        userId: u.id,
        deviceId: ids[1],
        endpoint: `https://push.example/${randomUUID()}`,
        p256dh: "x".repeat(20),
        auth: "yyyyyyyy",
      },
    });
    const list = await employeeDevices(manager, e.id);
    expect(list).toHaveLength(5);
    expect(list.find((d) => d.id === ids[0])).toMatchObject({ approved: true, revoked: false });
    expect((await status(office.revokeDevice(me, { deviceId: ids[1]! }))).status).toBe(403);
    await office.approveDevice(manager, { deviceId: ids[2]! });
    expect((await db.device.findUniqueOrThrow({ where: { id: ids[2] } })).approved).toBe(true);
    await office.revokeDevice(manager, { deviceId: ids[1]! });
    expect(await db.pushSubscription.count({ where: { userId: u.id, disabledAt: null } })).toBe(0);
    expect((await status(office.approveDevice(manager, { deviceId: ids[1]! }))).code).toBe("DEVICE_REVOKED");
    expect((await svc.registerDevice(me, {})).approved).toBe(false);
    for (const action of ["device.approve", "device.revoke"])
      expect(await db.auditLog.count({ where: { action, entityType: "Device" } })).toBeGreaterThan(0);
  });

  const attempt = async (deviceId: string, ip = "127.0.0.1", kind: "CHECK_IN" | "CHECK_OUT" = "CHECK_IN") => {
    const c = await svc.issueChallenge(eng, { projectId, kind });
    const input = { nonce: c.nonce, projectId, samples: samples(), deviceId, clientMutationId: randomUUID() };
    const meta = { receivedAt: new Date(), ip };
    return kind === "CHECK_IN"
      ? svc.checkIn(eng, input, { selfie: await photo(), site: await photo() }, meta)
      : svc.checkOut(eng, input, { selfie: null, site: await photo() }, meta);
  };

  it("the challenge returns the sample count from the settings", async () => {
    await db.setting.upsert({
      where: { key: "attendance.sampleCount" },
      update: { value: 7 },
      create: { key: "attendance.sampleCount", value: 7 },
    });
    expect((await svc.issueChallenge(eng, { projectId, kind: "CHECK_IN" })).sampleCount).toBe(7);
  });

  it("an address outside Egypt flags the check-in (never refuses it), once per person per day", async () => {
    await db.setting.upsert({
      where: { key: "attendance.checkoutRequiresReport" },
      update: { value: false },
      create: { key: "attendance.checkoutRequiresReport", value: false },
    });
    const dev = (await svc.registerDevice(eng, {})).deviceId;
    const a = await attempt(dev, "8.8.8.8");
    expect(a).toMatchObject({ outcome: "FLAGGED", code: null });
    expect(a.reasons).toContain("FOREIGN_IP");
    await attempt(dev, "8.8.4.4", "CHECK_OUT");
    expect(await db.attendanceException.count({ where: { employeeId: engEmployee, kind: "FOREIGN_IP" } })).toBe(1);
    await db.setting.upsert({
      where: { key: "attendance.flagForeignIp" },
      update: { value: false },
      create: { key: "attendance.flagForeignIp", value: false },
    });
    expect((await attempt(dev, "8.8.8.8")).reasons).not.toContain("FOREIGN_IP");
    await attempt(dev, "8.8.8.8", "CHECK_OUT");
    await db.setting.delete({ where: { key: "attendance.flagForeignIp" } });
  });

  it("a rejected phone does not stay silently flagged", async () => {
    const second = (await svc.registerDevice(eng, { label: "موبايل غريب" })).deviceId;
    await attempt(second);
    await attempt(second, "127.0.0.1", "CHECK_OUT");
    const x = await db.attendanceException.findUniqueOrThrow({ where: { dedupeKey: `NEW_DEVICE:${second}` } });
    await svc.decideException(manager, { exceptionId: x.id, resolution: "CONFIRM" });
    expect((await db.device.findUniqueOrThrow({ where: { id: second } })).revokedAt).not.toBeNull();
    // used again: the office hears about it again, once a day
    await attempt(second);
    await attempt(second, "127.0.0.1", "CHECK_OUT");
    expect(
      await db.attendanceException.count({
        where: { employeeId: engEmployee, kind: "NEW_DEVICE", status: "OPEN" },
      }),
    ).toBe(1);
  });

  it("ping exceptions carry the map and photo of the answer, and the send time", async () => {
    const dev = (await svc.registerDevice(eng, {})).deviceId;
    const r = await attempt(dev);
    await db.pushSubscription.create({
      data: {
        userId: engUser.id,
        endpoint: `https://push.example/${randomUUID()}`,
        p256dh: "x".repeat(20),
        auth: "yyyyyyyy",
      },
    });
    const mk = () => db.locationPing.create({ data: { sessionId: r.sessionId!, scheduledAt: new Date() } });
    const late = await mk();
    await sendPing(late.id, new Date(Date.now() - 20 * 60_000));
    const c = await svc.issueChallenge(eng, { projectId, kind: "PING", pingId: late.id });
    await svc.respondToPing(
      eng,
      late.id,
      { nonce: c.nonce, projectId, samples: samples(), deviceId: dev, clientMutationId: randomUUID() },
      { site: await photo() },
      { receivedAt: new Date() },
    );
    const missed = await mk();
    await sendPing(missed.id);
    await expirePing(missed.id, new Date(Date.now() + 34 * 60_000));
    const rows = (await exceptionsQueue(manager, {})).rows;
    const lateRow = rows.find((x) => x.kind === "PING_LATE")!;
    expect(lateRow.evidence?.sitePhotoId).toBeTruthy();
    expect(lateRow.evidence?.site).toBeTruthy();
    expect(lateRow.ping?.sentAt).toBeTruthy();
    expect(lateRow.ping?.respondedAt).toBeTruthy();
    const missedRow = rows.find((x) => x.kind === "PING_MISSED")!;
    expect(missedRow.ping).toMatchObject({ attempts: 0, respondedAt: null });
    await attempt(dev, "127.0.0.1", "CHECK_OUT");
  });

  it("no silent-site flag on a holiday or for an engineer on leave", async () => {
    const u = await buildUser(db, { role: "SITE_ENGINEER" });
    const e = await employee({ userId: u.id });
    const p = await buildProject(db, { members: [{ userId: u.id, role: "SITE_ENGINEER" }] });
    const silent = () =>
      db.attendanceException.count({ where: { employeeId: e.id, kind: "SILENT_SITE", projectId: p.project.id } });
    const board = (d: string) => morningBoard(cairoTimeToUtc(d, "07:35"));
    const holiday = addDays(todayCairo(), 10);
    await addHoliday(owner, { date: holiday, name: "عيد" });
    await board(holiday);
    expect(await silent()).toBe(0);
    const leaveDay = addDays(holiday, 1);
    await office.addLeave(manager, { employeeId: e.id, from: leaveDay, to: leaveDay, type: "ANNUAL" });
    await board(leaveDay);
    expect(await silent()).toBe(0);
    await board(addDays(holiday, 2));
    expect(await silent()).toBe(1);
  });

  it("a holiday or a schedule change re-derives the days payroll has not approved", async () => {
    const s = await schedule();
    const e = await employee({ fingerprintId: ref(), scheduleId: s.id });
    const d = addDays(todayCairo(), -8);
    const worked = addDays(d, 1);
    await commitFingerprint(
      manager,
      csv([`${e.fingerprintId},${worked} 09:40,C/In`, `${e.fingerprintId},${worked} 17:00,C/Out`]),
      "h.csv",
    );
    await db.$transaction(async (tx) => {
      const { deriveDayInTx } = await import("../core");
      await deriveDayInTx(tx, e.id, d, { final: true });
    });
    expect(await openKinds(e.id, d)).toEqual(["ABSENCE"]);
    const h = await addHoliday(owner, { date: d, name: "إجازة طارئة" });
    expect((await dayOf(e.id, d))?.status).toBe("HOLIDAY");
    expect(await openKinds(e.id, d)).toEqual([]);
    await removeHoliday(owner, { holidayId: h.holidayId });
    expect((await dayOf(e.id, d))?.status).toBe("ABSENT");
    expect(await openKinds(e.id, d)).toEqual(["ABSENCE"]);

    expect(await openKinds(e.id, worked)).toEqual(["LATE_ARRIVAL"]);
    await saveSchedule(owner, {
      scheduleId: s.id,
      startTime: "10:00",
      endTime: "17:00",
      graceMinutes: 15,
      weekendDays: [weekdayOf(d)],
    });
    expect((await dayOf(e.id, worked))?.status).toBe("PRESENT");
    expect(await openKinds(e.id, worked)).toEqual([]);
    expect((await dayOf(e.id, d))?.status).toBe("WEEKEND");
  });

  it("punches imported before the person had a number are linked when it is set", async () => {
    const number = ref();
    const d = addDays(todayCairo(), -10);
    const file = csv([`${number},${d} 09:00,C/In`, `${number},${d} 17:00,C/Out`]);
    await commitFingerprint(manager, file, "orphan.csv");
    expect(await db.fingerprintRow.count({ where: { rawEmployeeRef: number, employeeId: null } })).toBe(2);
    const made = await createEmployee(owner, {
      fullName: "موظف جديد",
      hireDate: "2026-01-01",
      paymentMethod: "CASH",
      scheduleId: officeSchedule,
    });
    await updateEmployee(owner, {
      employeeId: made.employeeId,
      fullName: "موظف جديد",
      paymentMethod: "CASH",
      scheduleId: officeSchedule,
      fingerprintId: number,
    });
    expect(await db.fingerprintRow.count({ where: { rawEmployeeRef: number, employeeId: made.employeeId } })).toBe(2);
    expect((await dayOf(made.employeeId, d))?.status).toBe("PRESENT");
  });

  it("…and when the same file is imported again", async () => {
    const number = ref();
    const d = addDays(todayCairo(), -11);
    const file = csv([`${number},${d} 09:00,C/In`, `${number},${d} 17:00,C/Out`]);
    await commitFingerprint(manager, file, "again.csv");
    const e = await employee({ fingerprintId: number });
    expect((await previewFingerprint(manager, file, "again.csv")).linkable).toBe(2);
    expect(await commitFingerprint(manager, file, "again.csv")).toMatchObject({ inserted: 0, linked: 2 });
    expect((await dayOf(e.id, d))?.status).toBe("PRESENT");
    expect((await status(commitFingerprint(manager, file, "again.csv"))).code).toBe("ALREADY_IMPORTED");
  });

  it("a small file with a cell at the far end of the sheet is refused, not spread over its columns", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("punches");
    ws.addRow(["رقم", "تاريخ"]);
    ws.getCell("XFD2").value = 1;
    const file = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const said = previewFingerprint(manager, file, "wide.xlsx").catch((e) => toProblem(e).body.details);
    expect(await said).toEqual([{ message: "TOO_MANY_ROWS" }]);
  });

  it("a file with unknown headers is mapped by the user, for preview and commit", async () => {
    const e = await employee({ fingerprintId: ref() });
    const d = addDays(todayCairo(), -3);
    const file = csv([`x,${e.fingerprintId},${d},09:00,دخول`, `x,${e.fingerprintId},${d},17:00,خروج`], "a,b,c,d,e");
    const pre = await previewFingerprint(manager, file, "odd.csv");
    expect(pre.needsMapping).toBe(true);
    expect(pre.columns.map((c) => c.header)).toEqual(["a", "b", "c", "d", "e"]);
    expect(pre.columns[1]!.sample).toBe(e.fingerprintId);
    expect((await status(commitFingerprint(manager, file, "odd.csv"))).status).toBe(422);
    const mapping = { ref: 1, date: 2, clock: 3, state: 4 };
    const mapped = await previewFingerprint(manager, file, "odd.csv", mapping);
    expect(mapped).toMatchObject({ needsMapping: false, rows: 2, errors: [] });
    expect((await commitFingerprint(manager, file, "odd.csv", mapping)).inserted).toBe(2);
    expect((await dayOf(e.id, d))?.status).toBe("PRESENT");
  });

  it("the preview does not call a day off late", async () => {
    const s = await schedule();
    const d = addDays(todayCairo(), -15);
    await db.workSchedule.update({ where: { id: s.id }, data: { weekendDays: [weekdayOf(d)] } });
    const e = await employee({ fingerprintId: ref(), scheduleId: s.id });
    const file = csv([`${e.fingerprintId},${d} 11:00,C/In`, `${e.fingerprintId},${d} 12:00,C/Out`]);
    expect((await previewFingerprint(manager, file, "off.csv")).problems).toEqual([]);
  });

  it("the month: totals per person and an Excel export", async () => {
    const e = await employee({ fingerprintId: ref() });
    const d = addDays(todayCairo(), -1);
    const month = d.slice(0, 7);
    await office.saveManualDay(manager, {
      employeeId: e.id,
      workDate: d,
      inTime: "10:00",
      outTime: "17:00",
      reason: "تصحيح",
    });
    const row = (await monthSheet(manager, month)).rows.find((r) => r.employee.id === e.id)!;
    expect(row.totals).toMatchObject({ worked: 1, late: 1, lateMinutes: 60, onTime: 0, confirmed: 0 });
    expect(row.totals.pings).toEqual({ ok: 0, late: 0, missed: 0 });
    const eng1 = (await monthSheet(manager, todayCairo().slice(0, 7))).rows.find((r) => r.employee.id === engEmployee)!;
    expect(eng1.totals.pings).toEqual({ ok: 0, late: 1, missed: 1 });
    expect((await status(monthSheetXlsx(eng, month))).status).toBe(403);
    const { buf, filename } = await monthSheetXlsx(manager, month);
    expect(filename).toBe(`attendance-${month}.xlsx`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["كشف الشهر", "الإجماليات", "الأيام"]);
    expect(JSON.stringify(wb.getWorksheet("الإجماليات")!.getSheetValues())).toContain("موظف مكتب");
  });
});
