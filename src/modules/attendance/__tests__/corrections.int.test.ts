/** What goes wrong around attendance and is put right: wrong device numbers, moved engineers, months already approved. */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, todayCairo } from "@/lib/time";
import { updateEmployee } from "@/modules/employees/service";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { commitFingerprint, previewFingerprint, releasePunches } from "../fingerprint";
import * as office from "../office";
import { employeeNumbers } from "../repo";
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
const SITE = { lat: 30.1, lng: 31.6 };
const samples = (at = Date.now()) =>
  [0, 1, 2, 3, 4].map((k) => ({
    lat: SITE.lat + k * 1e-6,
    lng: SITE.lng + k * 1e-6,
    accuracy: 8 + k,
    timestamp: at - 2000 - k * 500,
  }));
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
const csv = (lines: string[]) => Buffer.from(["AC-No,Time,State", ...lines].join("\n"));
const number = () => `7${Math.floor(Math.random() * 1e8)}`;
const today = todayCairo();

describe("attendance put right (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let accountant: Ctx;
  let scheduleId: string;

  const employee = (data: { fingerprintId?: string; userId?: string; hireDate?: Date; fullName?: string } = {}) =>
    db.employee.create({
      data: {
        code: `EMP-C-${randomUUID().slice(0, 8)}`,
        fullName: "موظف مكتب",
        hireDate: new Date("2026-01-01"),
        scheduleId,
        ...data,
      },
    });
  const statusOn = async (employeeId: string, d: string) =>
    (await db.attendanceDay.findUnique({ where: { employeeId_workDate: { employeeId, workDate: asDbDate(d) } } }))
      ?.status ?? null;
  const openOn = async (employeeId: string, d: string) =>
    (
      await db.attendanceException.findMany({
        where: { employeeId, workDate: asDbDate(d), status: "OPEN" },
        select: { kind: true },
      })
    )
      .map((x) => x.kind)
      .sort();
  const shift = (ref: string, d: string, from = "09:00", to = "17:00") => [
    `${ref},${d} ${from},C/In`,
    `${ref},${d} ${to},C/Out`,
  ];

  beforeAll(async () => {
    for (const [key, value] of [
      ["attendance.challengesPerMinute", 1000],
      ["attendance.checkoutRequiresReport", true],
    ] as const)
      await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    scheduleId = (
      await db.workSchedule.create({
        data: { name: "دوام", startTime: "09:00", endTime: "17:00", graceMinutes: 15, weekendDays: [] },
      })
    ).id;
  });

  it("a number set late: the file's working days without a punch are absences, from the hiring date on", async () => {
    const ref = number();
    const from = addDays(today, -9);
    const hired = addDays(from, 2);
    // the number was somebody else's before: their punch of the first day must not become the new person's
    const lines = [...shift(ref, from), ...shift(ref, hired), ...shift(ref, addDays(hired, 2))];
    await commitFingerprint(manager, csv(lines), "late-number.csv");
    const e = await employee({ hireDate: asDbDate(hired) });
    await updateEmployee(owner, {
      employeeId: e.id,
      fullName: "موظف مكتب",
      paymentMethod: "CASH",
      scheduleId,
      fingerprintId: ref,
    });
    expect(await db.fingerprintRow.count({ where: { employeeId: e.id } })).toBe(4);
    expect(await statusOn(e.id, from)).toBeNull();
    expect(await statusOn(e.id, hired)).toBe("PRESENT");
    expect(await statusOn(e.id, addDays(hired, 1))).toBe("ABSENT");
    expect(await openOn(e.id, addDays(hired, 1))).toEqual(["ABSENCE"]);
    expect(await statusOn(e.id, addDays(hired, 2))).toBe("PRESENT");
    // the same rule when the number is there before the import, and the preview says so
    const again = csv([...shift(ref, addDays(from, -1)), ...shift(ref, addDays(hired, 3))]);
    expect((await previewFingerprint(manager, again, "x.csv")).outside).toEqual([
      { employee: "موظف مكتب", punches: 2 },
    ]);
    await commitFingerprint(manager, again, "x.csv");
    expect(await db.fingerprintRow.count({ where: { employeeId: e.id } })).toBe(6);
  });

  it("a mistyped number: the punches are given back, go to their owner, and both people's days follow", async () => {
    const [mine, theirs] = [number(), number()];
    const [d1, d2] = [addDays(today, -7), addDays(today, -6)];
    await commitFingerprint(manager, csv([...shift(theirs, d1, "11:00"), ...shift(mine, d2)]), "mixed.csv");
    const ahmed = await employee({ fullName: "أحمد" });
    const save = (fingerprintId: string) =>
      updateEmployee(owner, {
        employeeId: ahmed.id,
        fullName: "أحمد",
        paymentMethod: "CASH",
        scheduleId,
        fingerprintId,
      });
    await save(theirs); // typed wrong
    expect(await openOn(ahmed.id, d1)).toEqual(["LATE_ARRIVAL"]);
    expect((await status(releasePunches(manager, { employeeId: ahmed.id, ref: theirs }))).code).toBe("NUMBER_IN_USE");
    await save(mine);
    const real = await employee({ fullName: "صاحب الرقم", fingerprintId: theirs });
    expect(await employeeNumbers(manager, ahmed.id)).toEqual([
      { ref: mine, current: true, punches: 2, from: d2, to: d2 },
      { ref: theirs, current: false, punches: 2, from: d1, to: d1 },
    ]);
    expect(await releasePunches(manager, { employeeId: ahmed.id, ref: theirs })).toEqual({
      released: 2,
      linked: 2,
      kept: 0,
    });
    expect(await statusOn(ahmed.id, d1)).toBe("ABSENT");
    expect(await openOn(ahmed.id, d1)).toEqual(["ABSENCE"]);
    expect(await statusOn(ahmed.id, d2)).toBe("PRESENT");
    expect(await openOn(real.id, d1)).toEqual(["LATE_ARRIVAL"]);
    expect((await status(releasePunches(manager, { employeeId: ahmed.id, ref: theirs }))).code).toBe(
      "NOTHING_TO_RELEASE",
    );
    expect(
      (await db.auditLog.findFirstOrThrow({ where: { action: "attendance.fingerprint.release" } })).after,
    ).toMatchObject({ number: theirs, punches: 2, movedTo: "صاحب الرقم" });
    // nobody moves punches of their own file, except the owner
    const own = await employee({ userId: accountant.userId, fingerprintId: number() });
    expect((await status(releasePunches(accountant, { employeeId: own.id, ref: theirs }))).code).toBe("OWN_ATTENDANCE");
  });

  it("whoever imports a file with their own punches: they count, and the owner is told", async () => {
    const me = await db.employee.findUniqueOrThrow({ where: { userId: accountant.userId } });
    const d = addDays(today, -4);
    const told = () => db.notification.count({ where: { userId: owner.userId, type: "attendance.ownImport" } });
    await commitFingerprint(accountant, csv(shift(number(), d)), "others.csv");
    expect(await told()).toBe(0);
    await commitFingerprint(accountant, csv(shift(me.fingerprintId!, d)), "mine.csv");
    expect(await statusOn(me.id, d)).toBe("PRESENT");
    expect(await told()).toBe(1);
    expect(
      (
        await db.auditLog.findFirstOrThrow({
          where: { action: "attendance.fingerprint.import", actorId: accountant.userId },
          orderBy: { at: "desc" },
        })
      ).after,
    ).toMatchObject({ ownRows: 2 });
    await commitFingerprint(owner, csv(shift(me.fingerprintId!, addDays(d, 1))), "owner.csv");
    expect(await told()).toBe(1);
  });

  it("a late day somebody confirmed, then recorded as a mission: nothing is left to deduct", async () => {
    const ref = number();
    const d = addDays(today, -3);
    const e = await employee({ fingerprintId: ref });
    await commitFingerprint(manager, csv(shift(ref, d, "10:30", "16:00")), "late.csv");
    const day = () =>
      db.attendanceDay.findUniqueOrThrow({
        where: { employeeId_workDate: { employeeId: e.id, workDate: asDbDate(d) } },
      });
    expect(await day()).toMatchObject({ status: "LATE", lateMinutes: 90, earlyLeaveMinutes: 60 });
    for (const x of await db.attendanceException.findMany({ where: { employeeId: e.id, status: "OPEN" } }))
      await svc.decideException(manager, { exceptionId: x.id, resolution: "CONFIRM" });
    await office.addLeave(manager, { employeeId: e.id, type: "MISSION", from: d, to: d });
    // payroll multiplies the minutes of the day, so a day that owes nothing deducts nothing
    expect(await day()).toMatchObject({ status: "PRESENT", lateMinutes: 0, earlyLeaveMinutes: 0 });
  });

  describe("on site", () => {
    let eng: Ctx;
    let engId: string;
    let siteA: string;
    let siteB: string;
    let device: string;
    const attempt = async (projectId: string, kind: "CHECK_IN" | "CHECK_OUT", id = randomUUID(), who = eng) => {
      const c = await svc.issueChallenge(who, { projectId, kind });
      const input = { nonce: c.nonce, projectId, samples: samples(), deviceId: device, clientMutationId: id };
      const meta = { receivedAt: new Date(), ip: "127.0.0.1" };
      const run = () =>
        kind === "CHECK_IN"
          ? shots.then(([selfie, site]) => svc.checkIn(who, input, { selfie: selfie!, site: site! }, meta))
          : shots.then(([, site]) => svc.checkOut(who, input, { selfie: null, site: site! }, meta));
      const shots = Promise.all([photo(), photo()]);
      return { first: await run(), again: run };
    };

    beforeAll(async () => {
      const u = await buildUser(db, { role: "SITE_ENGINEER" });
      const a = await buildProject(db, { members: [{ userId: u.id, role: "SITE_ENGINEER" }] });
      const b = await buildProject(db);
      [siteA, siteB] = [a.project.id, b.project.id];
      eng = { userId: u.id, role: "SITE_ENGINEER", projectIds: [siteA] };
      engId = (await employee({ userId: u.id })).id;
      device = (await svc.registerDevice(eng, {})).deviceId;
    });

    it("moved to another site while checked in: checks out of the first without its report, then into the second", async () => {
      await attempt(siteA, "CHECK_IN");
      // still on the team, the day's report is asked for first
      expect((await status(svc.issueChallenge(eng, { projectId: siteA, kind: "CHECK_OUT" }))).code).toBe(
        "REPORT_REQUIRED",
      );
      const moved: Ctx = { ...eng, projectIds: [siteB] };
      expect((await status(svc.issueChallenge(moved, { projectId: siteA, kind: "CHECK_IN" }))).status).toBe(403);
      const out = await attempt(siteA, "CHECK_OUT", randomUUID(), moved);
      expect(out.first).toMatchObject({ outcome: "PASSED", code: null });
      // the phone sends it again after a lost answer: the same answer, although the session is closed by now
      expect(await out.again()).toMatchObject({ outcome: "PASSED", replay: true });
      expect((await status(svc.issueChallenge(moved, { projectId: siteA, kind: "CHECK_OUT" }))).status).toBe(403);
      expect((await attempt(siteB, "CHECK_IN", randomUUID(), moved)).first.code).toBeNull();
      const backHome: Ctx = { ...eng, projectIds: [] };
      expect((await attempt(siteB, "CHECK_OUT", randomUUID(), backHome)).first.code).toBeNull();
    });

    it("a phone nobody decided about before the month was approved still works, and can be approved or refused", async () => {
      const phones = [
        (await svc.registerDevice(eng, { label: "تاني" })).deviceId,
        (await svc.registerDevice(eng, { label: "تالت" })).deviceId,
      ];
      const month = addDays(`${today.slice(0, 7)}-01`, -1); // last day of last month
      for (const deviceId of phones)
        await db.attendanceException.create({
          data: {
            employeeId: engId,
            workDate: asDbDate(month),
            kind: "NEW_DEVICE",
            dedupeKey: `NEW_DEVICE:${deviceId}`,
            detail: { deviceId },
          },
        });
      const run = await db.payrollRun.create({
        data: {
          periodYear: Number(month.slice(0, 4)),
          periodMonth: Number(month.slice(5, 7)),
          periodFrom: asDbDate(`${month.slice(0, 7)}-01`),
          periodTo: asDbDate(month),
          createdById: owner.userId,
          policyVersionId: (
            await db.policyVersion.create({ data: { versionNo: 7100, rules: [], createdById: owner.userId } })
          ).id,
        },
      });
      await db.$executeRawUnsafe(`ALTER TABLE "PayrollRun" DISABLE TRIGGER USER`);
      await db.$executeRaw`UPDATE "PayrollRun" SET "status" = 'DISPUTE_WINDOW', "disputeWindowEndsAt" = now(), "inputsHash" = 'x',
        "computedAt" = now(), "ownerApprovedById" = ${owner.userId}, "ownerApprovedAt" = now(),
        "accountantReviewedById" = ${owner.userId}, "accountantReviewedAt" = now(),
        "managerReviewedById" = ${owner.userId}, "managerReviewedAt" = now() WHERE "id" = ${run.id}`;
      await db.$executeRawUnsafe(`ALTER TABLE "PayrollRun" ENABLE TRIGGER USER`);
      device = phones[0]!;
      const r = await attempt(siteA, "CHECK_IN");
      expect(r.first).toMatchObject({ outcome: "FLAGGED", code: null });
      await office.approveDevice(manager, { deviceId: phones[0]! });
      const open = (deviceId: string) =>
        db.attendanceException.findUniqueOrThrow({ where: { dedupeKey: `NEW_DEVICE:${deviceId}` } });
      expect((await open(phones[0]!)).status).toBe("DISMISSED");
      await svc.decideException(manager, { exceptionId: (await open(phones[1]!)).id, resolution: "CONFIRM" });
      expect((await db.device.findUniqueOrThrow({ where: { id: phones[1]! } })).revokedAt).not.toBeNull();
    });

    it("a revoked phone signs the person out everywhere", async () => {
      await db.session.create({
        data: {
          id: randomUUID(),
          userId: eng.userId,
          token: randomUUID(),
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      await office.revokeDevice(manager, { deviceId: device });
      expect(await db.session.count({ where: { userId: eng.userId } })).toBe(0);
    });
  });
});
