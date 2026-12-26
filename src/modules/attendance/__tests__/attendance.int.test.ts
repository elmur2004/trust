import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { setPushSender } from "@/lib/push";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "@/lib/time";
import { buildProject, buildUser } from "@/test/fixtures/users";
import { commitFingerprint, previewFingerprint } from "../fingerprint";
import { autoCloseDay, morningBoard } from "../jobs";
import { expirePing, sendPing } from "../pings";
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
const photos = async () => ({ selfie: await photo(), site: await photo() });

/** 5 samples around a point `north` metres north of the site, fresh vs `at`. */
const samples = (site: { lat: number; lng: number }, north = 0, accuracy = 8, at = Date.now()) =>
  [0, 1, 2, 3, 4].map((k) => ({
    lat: site.lat + north / 111_195 + k * 1e-6,
    lng: site.lng + k * 1e-6,
    accuracy: accuracy + k,
    timestamp: at - 2000 - k * 500,
  }));

describe("attendance (real Postgres)", () => {
  const SITE = { lat: 30.1, lng: 31.6 };
  let engUser: { id: string };
  let eng: Ctx;
  let manager: Ctx;
  let accountant: Ctx;
  let projectId: string;
  let project2: string;
  let employeeId: string;
  let deviceId: string;
  const pushed: string[] = [];

  const attempt = async (
    ctx: Ctx,
    kind: "CHECK_IN" | "CHECK_OUT",
    pid: string,
    opts: { north?: number; accuracy?: number; nonce?: string; cmid?: string } = {},
  ) => {
    const nonce = opts.nonce ?? (await svc.issueChallenge(ctx, { projectId: pid, kind })).nonce;
    const input = {
      nonce,
      projectId: pid,
      samples: samples(SITE, opts.north ?? 0, opts.accuracy ?? 8),
      deviceId,
      clientMutationId: opts.cmid ?? randomUUID(),
    };
    const meta = { receivedAt: new Date(), ip: "127.0.0.1", userAgent: "vitest" };
    return {
      nonce,
      input,
      r: await (kind === "CHECK_IN"
        ? svc.checkIn(ctx, input, await photos(), meta)
        : svc.checkOut(ctx, input, await photos(), meta)),
    };
  };

  beforeAll(async () => {
    // the per-minute challenge limit is exercised separately; this file issues many challenges quickly
    await db.setting.upsert({
      where: { key: "attendance.challengesPerMinute" },
      update: { value: 1000 },
      create: { key: "attendance.challengesPerMinute", value: 1000 },
    });
    // phase 6: check-out needs the day's report (tested in tasks-reports); this file runs it off
    await db.setting.upsert({
      where: { key: "attendance.checkoutRequiresReport" },
      update: { value: false },
      create: { key: "attendance.checkoutRequiresReport", value: false },
    });
    setPushSender(async (sub) => {
      pushed.push(sub.endpoint);
      return { statusCode: 201 };
    });
    engUser = await buildUser(db, { role: "SITE_ENGINEER" });
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    const p1 = await buildProject(db, { members: [{ userId: engUser.id, role: "SITE_ENGINEER" }] });
    const p2 = await buildProject(db, { members: [{ userId: engUser.id, role: "SITE_ENGINEER" }] });
    projectId = p1.project.id;
    project2 = p2.project.id;
    eng = { userId: engUser.id, role: "SITE_ENGINEER", projectIds: [projectId, project2] };
    const schedule = await db.workSchedule.create({
      data: {
        name: `مواقع ${randomUUID().slice(0, 4)}`,
        startTime: "00:00",
        endTime: "23:58",
        graceMinutes: 600,
        weekendDays: [],
      },
    });
    employeeId = (
      await db.employee.create({
        data: {
          userId: engUser.id,
          code: `EMP-T-${randomUUID().slice(0, 6)}`,
          fullName: "مهندس اختبار",
          hireDate: new Date("2026-01-01"),
          scheduleId: schedule.id,
        },
      })
    ).id;
    deviceId = (await svc.registerDevice(eng, { label: "موبايل" })).deviceId;
  });

  afterAll(() => setPushSender(null));

  it("challenges: members only, active sites with a geofence, rate-limited per minute", async () => {
    const outsider: Ctx = { userId: engUser.id, role: "SITE_ENGINEER", projectIds: [] };
    expect((await status(svc.issueChallenge(outsider, { projectId, kind: "CHECK_IN" }))).status).toBe(403);
    expect((await status(svc.issueChallenge(accountant, { projectId, kind: "CHECK_IN" }))).status).toBe(403);
    const planned = await buildProject(db, { members: [{ userId: engUser.id, role: "SITE_ENGINEER" }] });
    await db.project.update({ where: { id: planned.project.id }, data: { status: "ON_HOLD" } });
    const c: Ctx = { ...eng, projectIds: [planned.project.id] };
    expect((await status(svc.issueChallenge(c, { projectId: planned.project.id, kind: "CHECK_IN" }))).code).toBe(
      "VALIDATION",
    );
    expect((await status(svc.issueChallenge(eng, { projectId, kind: "CHECK_OUT" }))).code).toBe("NO_OPEN_SESSION");
  });

  it("outside the fence and poor accuracy are rejected with evidence committed; 3 rejections raise one exception", async () => {
    const far = await attempt(eng, "CHECK_IN", projectId, { north: 100 + 10 + 101 });
    expect(far.r).toMatchObject({ outcome: "REJECTED", code: "OUTSIDE_FENCE" });
    expect(far.r.shortfallM).toBeGreaterThanOrEqual(100);
    const check = await db.geofenceCheck.findUniqueOrThrow({ where: { clientMutationId: far.input.clientMutationId } });
    expect(check.result).toBe("REJECTED");
    expect(check.selfieAssetId).toBeTruthy();
    const weak = await attempt(eng, "CHECK_IN", projectId, { accuracy: 150 });
    expect(weak.r.code).toBe("POOR_ACCURACY");
    await attempt(eng, "CHECK_IN", projectId, { north: 400 });
    await attempt(eng, "CHECK_IN", projectId, { north: 400 });
    const exc = await db.attendanceException.findMany({ where: { employeeId, kind: "OUTSIDE_FENCE_ATTEMPT" } });
    expect(exc).toHaveLength(1);
    expect(await db.attendanceSession.count({ where: { userId: engUser.id } })).toBe(0);
  });

  it("check-in inside the radius passes: session, photos linked, idempotent retry, replayed nonce refused", async () => {
    const ok = await attempt(eng, "CHECK_IN", projectId, { north: 60 });
    expect(ok.r.outcome).toBe("PASSED");
    const session = await db.attendanceSession.findUniqueOrThrow({
      where: { id: ok.r.sessionId! },
      include: { media: true, checks: true },
    });
    expect(session.media.map((m) => m.kind).sort()).toEqual(["PHOTO", "SELFIE"]);
    expect(session.checks).toHaveLength(1);
    // same clientMutationId → the original result, no second session
    const again = await svc.checkIn(eng, ok.input, await photos(), { receivedAt: new Date() });
    expect(again).toMatchObject({ replay: true, sessionId: ok.r.sessionId, outcome: "PASSED" });
    // the nonce cannot be used twice, even with a new mutation id
    const replayed = await svc.checkIn(eng, { ...ok.input, clientMutationId: randomUUID() }, await photos(), {
      receivedAt: new Date(),
    });
    expect(replayed).toMatchObject({ outcome: "REJECTED", code: "NONCE_INVALID" });
    // a second check-in while one is open is refused
    expect((await attempt(eng, "CHECK_IN", project2)).r).toMatchObject({
      outcome: "REJECTED",
      code: "ALREADY_CHECKED_IN",
    });
    // evidence is frozen
    await expect(
      db.geofenceCheck.update({ where: { id: session.checks[0]!.id }, data: { reasons: ["TAMPERED"] } }),
    ).rejects.toThrow(/immutable/);
    await expect(db.attendanceSession.update({ where: { id: session.id }, data: { checkInLat: "1" } })).rejects.toThrow(
      /immutable/,
    );
  });

  it("an expired nonce is refused as expired", async () => {
    const { nonce } = await svc.issueChallenge(eng, { projectId, kind: "CHECK_OUT" });
    const late = new Date(Date.now() + 5 * 60_000);
    const r = await svc.checkOut(
      eng,
      { nonce, projectId, samples: samples(SITE, 0, 8, late.getTime()), deviceId, clientMutationId: randomUUID() },
      await photos(),
      { receivedAt: late },
    );
    expect(r).toMatchObject({ outcome: "REJECTED", code: "NONCE_EXPIRED" });
  });

  it("pings: no subscription → SKIPPED + PUSH_DISABLED; sent → OK; late → LATE; missed → exception only", async () => {
    const session = await db.attendanceSession.findFirstOrThrow({ where: { userId: engUser.id, checkOutAt: null } });
    const mk = () =>
      db.locationPing.create({ data: { sessionId: session.id, scheduledAt: new Date(Date.now() - 60_000) } });
    const p0 = await mk();
    expect(await sendPing(p0.id)).toBe("SKIPPED");
    expect(await db.attendanceException.count({ where: { employeeId, kind: "PUSH_DISABLED" } })).toBe(1);

    await db.pushSubscription.create({
      data: {
        userId: engUser.id,
        endpoint: `https://push.example/${randomUUID()}`,
        p256dh: "x".repeat(20),
        auth: "yyyyyyyy",
      },
    });
    const p1 = await mk();
    expect(await sendPing(p1.id)).toBe("SENT");
    expect(pushed.length).toBeGreaterThan(0);
    const answer = async (pingId: string, receivedAt = new Date()) => {
      const { nonce } = await svc.issueChallenge(eng, { projectId, kind: "PING", pingId });
      return svc.respondToPing(
        eng,
        pingId,
        {
          nonce,
          projectId,
          samples: samples(SITE, 20, 8, receivedAt.getTime()),
          deviceId,
          clientMutationId: randomUUID(),
        },
        { site: await photo() },
        { receivedAt },
      );
    };
    expect((await answer(p1.id)).pingStatus).toBe("OK");

    // sent 20 minutes ago → LATE (+ exception), never a deduction
    const p2 = await mk();
    await sendPing(p2.id, new Date(Date.now() - 20 * 60_000));
    expect((await answer(p2.id)).pingStatus).toBe("LATE");
    expect(await db.attendanceException.count({ where: { employeeId, kind: "PING_LATE" } })).toBe(1);

    const p3 = await mk();
    await sendPing(p3.id);
    // the late deadline is 30 min; the sweeper waits a 3-minute upload grace on top
    expect(await expirePing(p3.id, new Date(Date.now() + 31 * 60_000))).toBe("noop");
    expect(await expirePing(p3.id, new Date(Date.now() + 34 * 60_000))).toBe("MISSED");
    const missed = await db.attendanceException.findFirstOrThrow({ where: { employeeId, kind: "PING_MISSED" } });
    expect(missed.status).toBe("OPEN");
    expect((await status(answer(p3.id))).code).toBe("PING_CLOSED");
    // expire twice is a no-op
    expect(await expirePing(p3.id, new Date(Date.now() + 40 * 60_000))).toBe("noop");
    // the manager decides; only CONFIRMED reaches payroll
    expect((await status(svc.decideException(eng, { exceptionId: missed.id, resolution: "CONFIRM" }))).status).toBe(
      403,
    );
    await svc.decideException(manager, { exceptionId: missed.id, resolution: "CONFIRM", note: "مكانش في الموقع" });
    expect((await db.attendanceException.findUniqueOrThrow({ where: { id: missed.id } })).status).toBe("CONFIRMED");
    expect((await status(svc.decideException(manager, { exceptionId: missed.id, resolution: "DISMISS" }))).code).toBe(
      "EXCEPTION_DECIDED",
    );
  });

  it("check-out closes the session and cancels the pings left; A → B the same day counts travel", async () => {
    const session = await db.attendanceSession.findFirstOrThrow({ where: { userId: engUser.id, checkOutAt: null } });
    const scheduled = await db.locationPing.create({
      data: { sessionId: session.id, scheduledAt: new Date(Date.now() + 3600_000) },
    });
    const out = await attempt(eng, "CHECK_OUT", projectId);
    expect(out.r.outcome).not.toBe("REJECTED");
    expect((await db.locationPing.findUniqueOrThrow({ where: { id: scheduled.id } })).status).toBe("CANCELLED");
    const b = await attempt(eng, "CHECK_IN", project2);
    expect(b.r.outcome).not.toBe("REJECTED");
    await attempt(eng, "CHECK_OUT", project2);
    const day = await db.attendanceDay.findUniqueOrThrow({
      where: { employeeId_workDate: { employeeId, workDate: asDbDate(todayCairo()) } },
    });
    expect(day.source).toBe("FIELD");
    expect(day.travelMinutes).toBeGreaterThanOrEqual(0);
    expect(day.status === "PRESENT" || day.status === "LATE").toBe(true);
  });

  it("a second device raises NEW_DEVICE; dismissing it approves the device", async () => {
    const second = await svc.registerDevice(eng, { label: "موبايل تاني" });
    expect(second.approved).toBe(false);
    const prev = deviceId;
    deviceId = second.deviceId;
    const r = await attempt(eng, "CHECK_IN", projectId);
    expect(r.r.outcome).toBe("FLAGGED");
    expect(r.r.reasons).toContain("NEW_DEVICE");
    const exc = await db.attendanceException.findUniqueOrThrow({
      where: { dedupeKey: `NEW_DEVICE:${second.deviceId}` },
    });
    await svc.decideException(manager, { exceptionId: exc.id, resolution: "DISMISS", note: "موبايل جديد" });
    expect((await db.device.findUniqueOrThrow({ where: { id: second.deviceId } })).approved).toBe(true);
    await attempt(eng, "CHECK_OUT", projectId);
    deviceId = prev;
  });

  it("concurrent check-ins with two nonces: exactly one session", async () => {
    const [a, b] = await Promise.all([
      svc.issueChallenge(eng, { projectId, kind: "CHECK_IN" }),
      svc.issueChallenge(eng, { projectId, kind: "CHECK_IN" }),
    ]);
    const go = async (nonce: string) =>
      svc.checkIn(
        eng,
        { nonce, projectId, samples: samples(SITE), deviceId, clientMutationId: randomUUID() },
        await photos(),
        { receivedAt: new Date() },
      );
    // both attempts are logged; the second is a committed rejection (evidence kept), never a second session
    const r = await Promise.all([go(a.nonce), go(b.nonce)]);
    expect(r.filter((x) => x.outcome !== "REJECTED")).toHaveLength(1);
    expect(r.find((x) => x.outcome === "REJECTED")?.code).toBe("ALREADY_CHECKED_IN");
    expect(await db.attendanceSession.count({ where: { userId: engUser.id, checkOutAt: null } })).toBe(1);
  });

  it("auto-close: a forgotten session gets NO_CHECKOUT and is closed once", async () => {
    const r1 = await autoCloseDay(new Date(Date.now() + 24 * 3600_000));
    expect(r1.closed).toBeGreaterThanOrEqual(1);
    expect(await db.attendanceSession.count({ where: { userId: engUser.id, checkOutAt: null } })).toBe(0);
    const s = await db.attendanceSession.findFirstOrThrow({ where: { userId: engUser.id, autoClosed: true } });
    expect(await db.attendanceException.count({ where: { dedupeKey: `NO_CHECKOUT:${s.id}` } })).toBe(1);
    expect((await autoCloseDay(new Date(Date.now() + 24 * 3600_000))).closed).toBe(0);
  });

  it("morning status: reason required for no-work days, last write wins, silent sites flagged", async () => {
    expect((await status(svc.postMorningStatus(eng, { projectId, status: "NO_WORK_TODAY" }))).status).toBe(422);
    const a = await svc.postMorningStatus(eng, { projectId, status: "RUNNING", clientMutationId: randomUUID() });
    const b = await svc.postMorningStatus(eng, {
      projectId,
      status: "MATERIALS_ON_THE_WAY",
      note: "الأسمنت جاي الساعة ١٠",
    });
    expect(a.morningStatusId).toBe(b.morningStatusId);
    expect((await status(svc.postMorningStatus(accountant, { projectId, status: "RUNNING" }))).status).toBe(403);
    const r = await morningBoard(cairoTimeToUtc(todayCairo(), "07:35"));
    expect(r.silent).toBeGreaterThanOrEqual(1); // project2 said nothing
    expect(
      await db.attendanceException.count({ where: { employeeId, kind: "SILENT_SITE", projectId: project2 } }),
    ).toBe(1);
    expect(await db.attendanceException.count({ where: { employeeId, kind: "SILENT_SITE", projectId } })).toBe(0);
  });

  it("fingerprint import: problems only, the same file twice is refused, overlapping files add new punches", async () => {
    const office = await db.workSchedule.create({
      data: {
        name: `مكتب ${randomUUID().slice(0, 4)}`,
        startTime: "09:00",
        endTime: "17:00",
        graceMinutes: 15,
        weekendDays: [5],
      },
    });
    const ref = String(Math.floor(Math.random() * 1e6));
    const emp = await db.employee.create({
      data: {
        code: `EMP-F-${randomUUID().slice(0, 6)}`,
        fullName: "موظف مكتب",
        hireDate: new Date("2026-01-01"),
        scheduleId: office.id,
        fingerprintId: ref,
      },
    });
    const day = addDays(todayCairo(), -7);
    const csv = (lines: string[]) => Buffer.from(["AC-No,Time,State", ...lines].join("\n"));
    const file1 = csv([
      `${ref},${day} 09:40,C/In`,
      `${ref},${day} 09:41,C/In`,
      `${ref},${day} 17:05,C/Out`,
      `999999,${day} 09:00,C/In`,
    ]);
    const pre = await previewFingerprint(manager, file1, "export.csv");
    expect(pre.unknownRefs).toEqual(["999999"]);
    const mine = pre.problems.find((p) => p.ref === ref)!;
    expect(mine.problems).toEqual(["LATE_ARRIVAL"]);
    expect(mine.duplicates).toBe(1);
    const c1 = await commitFingerprint(manager, file1, "export.csv");
    expect(c1.inserted).toBe(4);
    expect((await status(commitFingerprint(manager, file1, "export.csv"))).code).toBe("ALREADY_IMPORTED");
    const file2 = csv([
      `${ref},${day} 09:40,C/In`,
      `${ref},${day} 17:05,C/Out`,
      `${ref},${addDays(day, 1)} 08:55,C/In`,
    ]);
    const c2 = await commitFingerprint(manager, file2, "export2.csv");
    expect(c2.inserted).toBe(1);
    const d = await db.attendanceDay.findUniqueOrThrow({
      where: { employeeId_workDate: { employeeId: emp.id, workDate: asDbDate(day) } },
    });
    expect(d).toMatchObject({ status: "LATE", source: "FINGERPRINT", lateMinutes: 40 });
    const late = await db.attendanceException.findUniqueOrThrow({
      where: { dedupeKey: `LATE_ARRIVAL:${emp.id}:${day}` },
    });
    // a mission for a late arrival excuses the lateness; no whole-day leave record for a part-day problem
    await svc.decideException(manager, { exceptionId: late.id, resolution: "MISSION", note: "مأمورية" });
    expect(await db.leaveRecord.count({ where: { sourceExceptionId: late.id } })).toBe(0);
    expect((await db.attendanceException.findUniqueOrThrow({ where: { id: late.id } })).status).not.toBe("OPEN");
    expect((await status(previewFingerprint(eng, file1, "x.csv"))).status).toBe(403);
    expect(cairoTimeToUtc(day, "09:40").getTime()).toBe(d.firstIn!.getTime());
  });

  it("fingerprint parsing: date + clock columns, exact duplicates dropped, near-duplicates flagged, problems clear across files", async () => {
    const office = await db.workSchedule.create({
      data: {
        name: `مكتب ${randomUUID().slice(0, 4)}`,
        startTime: "09:00",
        endTime: "17:00",
        graceMinutes: 15,
        weekendDays: [5],
      },
    });
    const ref = `00${Math.floor(Math.random() * 1e6)}`; // leading zeros survive (cells stay text)
    const emp = await db.employee.create({
      data: {
        code: `EMP-G-${randomUUID().slice(0, 6)}`,
        fullName: "موظف مكتب ٢",
        hireDate: new Date("2026-01-01"),
        scheduleId: office.id,
        fingerprintId: ref,
      },
    });
    const day = addDays(todayCairo(), -9);
    const csv = (lines: string[]) => Buffer.from(["No,Date,Clock", ...lines].join("\n"));
    const f1 = csv([`${ref},${day},08:58`, `${ref},${day},08:58`, `${ref},${day},09:00`]);
    const c1 = await commitFingerprint(manager, f1, "split.csv");
    expect(c1.inserted).toBe(2); // the identical row is one punch
    const rows = await db.fingerprintRow.findMany({ where: { employeeId: emp.id }, orderBy: { punchedAt: "asc" } });
    expect(rows.map((r) => [r.punchedAt.getTime(), r.isDuplicate])).toEqual([
      [cairoTimeToUtc(day, "08:58").getTime(), false],
      [cairoTimeToUtc(day, "09:00").getTime(), true],
    ]);
    const missing = await db.attendanceException.findUniqueOrThrow({
      where: { dedupeKey: `MISSING_OUT:${emp.id}:${day}` },
    });
    expect(missing.status).toBe("OPEN");
    // the evening punch arrives in the next export: the day is complete, the problem clears itself
    await commitFingerprint(manager, csv([`${ref},${day},17:10`]), "split2.csv");
    expect((await db.attendanceException.findUniqueOrThrow({ where: { id: missing.id } })).status).toBe("DISMISSED");
    const d = await db.attendanceDay.findUniqueOrThrow({
      where: { employeeId_workDate: { employeeId: emp.id, workDate: asDbDate(day) } },
    });
    expect(d).toMatchObject({ status: "PRESENT", lateMinutes: 0, exceptionsCount: 0 });
  });

  it("next-day check-out closes the session on its own day; sent pings are cancelled; answers past the deadline are logged rejections", async () => {
    const yesterday = addDays(todayCairo(), -1);
    const stale = await db.attendanceSession.create({
      data: {
        userId: engUser.id,
        projectId,
        workDate: asDbDate(yesterday),
        checkInAt: cairoTimeToUtc(yesterday, "09:00"),
        checkInLat: SITE.lat,
        checkInLng: SITE.lng,
        checkInAccuracy: 8,
        checkInDistance: 0,
      },
    });
    const ping = await db.locationPing.create({
      data: { sessionId: stale.id, scheduledAt: cairoTimeToUtc(yesterday, "12:00") },
    });
    expect(await sendPing(ping.id)).toBe("SENT");
    const out = await attempt(eng, "CHECK_OUT", projectId);
    expect(out.r.outcome).toBe("PASSED");
    const closed = await db.attendanceSession.findUniqueOrThrow({ where: { id: stale.id } });
    expect(closed.autoClosed).toBe(true);
    expect(closed.checkOutAt!.toISOString().slice(0, 10) <= yesterday).toBe(true);
    expect((await db.locationPing.findUniqueOrThrow({ where: { id: ping.id } })).status).toBe("CANCELLED");
    expect(await db.attendanceException.count({ where: { dedupeKey: `NO_CHECKOUT:${stale.id}` } })).toBe(1);

    // an answer that reaches the server after the late deadline is recorded (evidence kept) and refused
    const today = await attempt(eng, "CHECK_IN", projectId);
    const p = await db.locationPing.create({ data: { sessionId: today.r.sessionId!, scheduledAt: new Date() } });
    await sendPing(p.id, new Date(Date.now() - 30 * 60_000 + 10_000));
    const { nonce } = await svc.issueChallenge(eng, { projectId, kind: "PING", pingId: p.id });
    const at = new Date(Date.now() + 20_000);
    const late = await svc.respondToPing(
      eng,
      p.id,
      { nonce, projectId, samples: samples(SITE, 0, 8, at.getTime()), deviceId, clientMutationId: randomUUID() },
      { site: await photo() },
      { receivedAt: at },
    );
    expect(late).toMatchObject({ outcome: "REJECTED", code: "PING_CLOSED" });
    expect(await db.geofenceCheck.count({ where: { pingId: p.id, result: "REJECTED" } })).toBe(1);
    // the sweeper waits the upload grace, then the ping fails (an attempt was made, none passed)
    expect(await expirePing(p.id, new Date(Date.now() + 60_000))).toBe("noop");
    expect(await expirePing(p.id, new Date(Date.now() + 4 * 60_000))).toBe("FAILED");
    await attempt(eng, "CHECK_OUT", projectId);
  });

  it("fingerprint across exports: files out of order, the same punch twice, someone absent all period", async () => {
    const office = await db.workSchedule.create({
      data: {
        name: `مكتب ${randomUUID().slice(0, 4)}`,
        startTime: "09:00",
        endTime: "17:00",
        graceMinutes: 15,
        weekendDays: [],
      },
    });
    const mk = async (ref: string) =>
      db.employee.create({
        data: {
          code: `EMP-X-${randomUUID().slice(0, 6)}`,
          fullName: "موظف",
          hireDate: new Date("2026-01-01"),
          scheduleId: office.id,
          fingerprintId: ref,
        },
      });
    const refA = `7${Math.floor(Math.random() * 1e6)}`;
    const refB = `8${Math.floor(Math.random() * 1e6)}`;
    const a = await mk(refA);
    const b = await mk(refB); // never punches
    const csv = (lines: string[]) => Buffer.from(["AC-No,Time,State", ...lines].join("\n"));
    const open = async (empId: string, d: string) =>
      (
        await db.attendanceException.findMany({
          where: { employeeId: empId, workDate: asDbDate(d), status: "OPEN" },
          select: { kind: true },
        })
      )
        .map((x) => x.kind)
        .sort();
    const day = addDays(todayCairo(), -12);
    // the evening export arrives first: one OUT punch is "missing in" only (never also "out without in")
    await commitFingerprint(manager, csv([`${refA},${day} 17:05,C/Out`]), "evening.csv");
    expect(await open(a.id, day)).toContain("MISSING_IN");
    expect(await open(a.id, day)).not.toContain("OUT_WITHOUT_IN");
    expect(await open(b.id, day)).toEqual(["ABSENCE"]); // absent all period, not in the file at all
    // then the morning export: punches are ordered by time, the day is complete
    await commitFingerprint(manager, csv([`${refA},${day} 08:55,C/In`]), "morning.csv");
    expect(await open(a.id, day)).toEqual([]);
    expect(await db.attendanceException.count({ where: { dedupeKey: `OUT_WITHOUT_IN:${a.id}:${day}` } })).toBe(0);

    // the same punch in two exports (with and without seconds) is one punch: the day still misses its check-out
    const day2 = addDays(todayCairo(), -13);
    await commitFingerprint(manager, csv([`${refA},${day2} 08:58:10,C/In`]), "with-seconds.csv");
    await commitFingerprint(manager, csv([`${refA},${day2} 08:58,C/In`]), "without-seconds.csv");
    expect(await open(a.id, day2)).toEqual(["MISSING_OUT"]);
  });

  it("the nightly job catches up on days it missed", async () => {
    const later = new Date(Date.now() + 3 * 24 * 3600_000);
    await autoCloseDay(later);
    for (const d of [addDays(todayCairo(), 1), addDays(todayCairo(), 2)])
      expect(await db.attendanceException.count({ where: { dedupeKey: `ABSENCE:${employeeId}:${d}` } })).toBe(1);
  });

  it("a selfie can never be published to the client", async () => {
    const selfie = await db.mediaAsset.findFirstOrThrow({ where: { kind: "SELFIE", uploadedById: engUser.id } });
    await expect(
      db.mediaAsset.update({ where: { id: selfie.id }, data: { visibility: "CLIENT_APPROVED" } }),
    ).rejects.toThrow();
  });
});
