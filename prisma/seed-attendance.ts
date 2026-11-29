/**
 * Phase 5 seed. History (earlier days) is written directly — the services only accept server-now attempts — and then
 * every day is derived with the real `deriveDayInTx`; today's morning status and the fingerprint import go through
 * the services. Idempotent: skipped when the villa engineer already has sessions.
 */
import sharp from "sharp";
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo } from "../src/lib/time";
import { deriveDayInTx, raiseException } from "../src/modules/attendance/core";
import { commitFingerprint } from "../src/modules/attendance/fingerprint";
import { storage } from "../src/lib/storage";
import { weekdayOf } from "../src/modules/attendance/rules";
import { postMorningStatus } from "../src/modules/attendance/service";

export async function seedAttendance(db: PrismaClient) {
  const shaimaa = await db.user.findUnique({
    where: { username: "shaimaa" },
    select: { id: true, employee: { select: { id: true } } },
  });
  const youssef = await db.user.findUnique({
    where: { username: "youssef" },
    select: { id: true, employee: { select: { id: true } } },
  });
  const manager = await db.user.findUnique({ where: { username: "mahmoud" }, select: { id: true } });
  const villa = await db.project.findUnique({
    where: { code: "PRJ-2026-0001" },
    select: { id: true, lat: true, lng: true, status: true },
  });
  if (!shaimaa?.employee || !youssef || !manager || !villa?.lat || !villa.lng) return { seeded: false };
  if ((await db.attendanceSession.count({ where: { userId: shaimaa.id } })) > 0) return { seeded: false };

  // devices (first device approved)
  for (const u of [shaimaa, youssef]) {
    if ((await db.device.count({ where: { userId: u.id } })) === 0)
      await db.device.create({
        data: { userId: u.id, label: "موبايل الموقع", approved: true, approvedAt: new Date() },
      });
  }

  // office fingerprint ids
  const office = [
    ["amr", "1001"],
    ["mahmoud", "1002"],
    ["ahmed.acc", "1003"],
    ["nour", "1004"],
  ] as const;
  for (const [username, ref] of office) {
    const u = await db.user.findUnique({
      where: { username },
      select: { employee: { select: { id: true, fingerprintId: true } } },
    });
    if (u?.employee && !u.employee.fingerprintId)
      await db.employee.update({ where: { id: u.employee.id }, data: { fingerprintId: ref } });
  }

  const lat = villa.lat.toNumber();
  const lng = villa.lng.toNumber();
  const today = todayCairo();
  const days: string[] = [];
  for (let k = 7; days.length < 4 && k >= 1; k--) {
    const d = addDays(today, -k);
    if (weekdayOf(d) !== 5) days.push(d); // Friday is the weekend
  }
  const photo = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#9a8f7c" } })
    .webp()
    .toBuffer();

  for (const [k, d] of days.entries()) {
    const inAt = cairoTimeToUtc(d, k === 1 ? "08:40" : "07:55"); // one late day
    const outAt = cairoTimeToUtc(d, k === 2 ? "15:20" : "16:05"); // one early leave
    const s = await db.attendanceSession.create({
      data: {
        userId: shaimaa.id,
        projectId: villa.id,
        workDate: asDbDate(d),
        checkInAt: inAt,
        checkInLat: lat + 0.0002,
        checkInLng: lng + 0.0001,
        checkInAccuracy: 9,
        checkInDistance: 24,
        flagged: k === 3,
      },
    });
    await storage.put(`seed/attendance/${s.id}.webp`, photo);
    const media = await db.mediaAsset.create({
      data: {
        kind: "PHOTO",
        storageKey: `seed/attendance/${s.id}.webp`,
        mime: "image/webp",
        sizeBytes: photo.byteLength,
        width: 320,
        height: 240,
        uploadedById: shaimaa.id,
        projectId: villa.id,
        attendanceSessionId: s.id,
        takenAt: inAt,
      },
    });
    const check = await db.geofenceCheck.create({
      data: {
        sessionId: s.id,
        userId: shaimaa.id,
        projectId: villa.id,
        kind: "CHECK_IN",
        result: k === 3 ? "FLAGGED" : "PASSED",
        reasons: k === 3 ? ["JITTER_SUSPECT"] : [],
        samples: [{ lat: lat + 0.0002, lng: lng + 0.0001, accuracy: 9, timestamp: inAt.getTime() }],
        bestLat: lat + 0.0002,
        bestLng: lng + 0.0001,
        bestAccuracy: 9,
        distanceM: 24,
        sitePhotoAssetId: media.id,
        at: inAt,
      },
    });
    await db.attendanceSession.update({
      where: { id: s.id },
      data: { checkOutAt: outAt, checkOutLat: lat, checkOutLng: lng, checkOutAccuracy: 12, checkOutDistance: 10 },
    });
    // one ping per day: the second day's was missed
    const ping = await db.locationPing.create({ data: { sessionId: s.id, scheduledAt: cairoTimeToUtc(d, "11:00") } });
    const sentAt = cairoTimeToUtc(d, "11:00");
    await db.locationPing.update({
      where: { id: ping.id },
      data: {
        status: "SENT",
        sentAt,
        okUntil: new Date(sentAt.getTime() + 10 * 60_000),
        lateUntil: new Date(sentAt.getTime() + 30 * 60_000),
      },
    });
    await db.$transaction(async (tx) => {
      if (k === 1) {
        await tx.locationPing.update({ where: { id: ping.id }, data: { status: "MISSED" } });
        await raiseException(tx, {
          employeeId: shaimaa.employee!.id,
          workDate: d,
          kind: "PING_MISSED",
          dedupeKey: `PING_MISSED:${ping.id}`,
          severity: 2,
          projectId: villa.id,
          sourceType: "LocationPing",
          sourceId: ping.id,
        });
      }
      if (k === 3)
        await raiseException(tx, {
          employeeId: shaimaa.employee!.id,
          workDate: d,
          kind: "JITTER_SUSPECT",
          dedupeKey: `JITTER_SUSPECT:${check.id}`,
          severity: 1,
          projectId: villa.id,
          sourceType: "GeofenceCheck",
          sourceId: check.id,
          detail: { checkId: check.id },
        });
      await deriveDayInTx(tx, shaimaa.employee!.id, d, { final: true });
    });
    // pings answered on the other days
    if (k !== 1) {
      const answer = await db.geofenceCheck.create({
        data: {
          userId: shaimaa.id,
          projectId: villa.id,
          kind: "PING",
          pingId: ping.id,
          result: "PASSED",
          reasons: [],
          samples: [{ lat, lng, accuracy: 11, timestamp: sentAt.getTime() + 4 * 60_000 }],
          bestLat: lat,
          bestLng: lng,
          bestAccuracy: 11,
          distanceM: 5,
          at: new Date(sentAt.getTime() + 4 * 60_000),
        },
      });
      await db.locationPing.update({
        where: { id: ping.id },
        data: { status: "OK", respondedAt: answer.at, checkId: answer.id },
      });
    }
  }

  // today's morning status for the villa through the service (the Zagazig flat stays silent)
  if (villa.status === "ACTIVE") {
    const ctx: Ctx = { userId: shaimaa.id, role: "SITE_ENGINEER", projectIds: [villa.id] };
    await postMorningStatus(ctx, { projectId: villa.id, status: "RUNNING", note: "النقاشة شغالين في الدور الأول" });
  }

  // office fingerprint export for the last working days (late, missing out, early leave)
  const lines = ["AC-No,Time,State"];
  for (const [k, d] of days.entries()) {
    lines.push(`1001,${d} 08:55,C/In`, `1001,${d} 17:10,C/Out`);
    lines.push(`1002,${d} ${k === 0 ? "09:40" : "09:05"},C/In`, `1002,${d} 17:02,C/Out`);
    if (k !== 2) lines.push(`1003,${d} 09:00,C/In`, `1003,${d} ${k === 3 ? "15:30" : "17:00"},C/Out`);
    lines.push(`1004,${d} 09:10,C/In`);
    if (k !== 1) lines.push(`1004,${d} 17:15,C/Out`);
  }
  const owner = await db.user.findUniqueOrThrow({ where: { username: "amr" }, select: { id: true } });
  const fp = await commitFingerprint(
    { userId: owner.id, role: "OWNER" },
    Buffer.from(lines.join("\n")),
    "office-export.csv",
  );
  return { seeded: true, days: days.length, fingerprintRows: fp.rows };
}
