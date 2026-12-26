/**
 * Attendance writes (docs/modules/06-attendance-geofence.md, docs/plans/phase-5.md). The client collects GPS samples
 * and camera photos; the server decides with server time. Every attempt leaves a GeofenceCheck (evidence) — a
 * rejection is a committed RESULT, not a thrown error. Lock order: per-user advisory lock → nonce (conditional
 * UPDATE) → session / ping row → device → media rows → GeofenceCheck → session → exceptions → deriveDay.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { audit } from "@/lib/audit";
import { assertCan, can, LIST, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, RateLimited, Validation } from "@/lib/errors";
import type { GeoSample } from "@/lib/geo";
import { addDays, asDbDate, cairoTimeToUtc, todayCairo, workDateOf } from "@/lib/time";
import { discardStored, storeImage, type StoredImage } from "@/modules/media/service";
import { hamming } from "@/modules/media/process";
import { hasWrittenReport } from "@/modules/reports/service";
import { getSettings } from "@/modules/settings/service";
import {
  autoClear,
  clearForDay,
  deriveDayInTx,
  employeeOfUser,
  lockEmployeeDay,
  raiseException,
  refreshDayCount,
} from "./core";
import { isEgyptianIp } from "./ip";
import { revokeDeviceInTx } from "./office";
import { planPingsForSession } from "./pings";
import { evaluateCheck, sanitizeSamples } from "./rules";
import {
  attemptInput,
  challengeInput,
  closeSessionInput,
  decideExceptionInput,
  morningInput,
  type AttemptInput,
  type MorningInput,
} from "./schema";

type Kind = "CHECK_IN" | "CHECK_OUT" | "PING";

export interface Photo {
  data: Buffer;
  mime: string;
}

export interface AttemptMeta {
  /** Taken before the body was read, so a slow upload does not fail the nonce TTL. */
  receivedAt: Date;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AttemptResult {
  outcome: "PASSED" | "FLAGGED" | "REJECTED";
  /** Error code for rejections (mapped to 4xx by the route). */
  code: string | null;
  reasons: string[];
  shortfallM: number | null;
  sessionId: string | null;
  pingStatus?: "OK" | "LATE" | null;
  replay: boolean;
}

const REJECTION_CODE: Record<string, string> = {
  NO_FRESH_SAMPLE: "STALE_POSITION",
  POOR_ACCURACY: "POOR_ACCURACY",
  OUTSIDE_FENCE: "OUTSIDE_FENCE",
  NONCE_INVALID: "NONCE_INVALID",
  NONCE_EXPIRED: "NONCE_EXPIRED",
  ALREADY_CHECKED_IN: "ALREADY_CHECKED_IN",
  ALREADY_CHECKED_OUT: "ALREADY_CHECKED_OUT",
  NO_OPEN_SESSION: "NO_OPEN_SESSION",
  PING_CLOSED: "PING_CLOSED",
  REPORT_REQUIRED: "REPORT_REQUIRED",
};

const FLAG_KIND = {
  JITTER_SUSPECT: "JITTER_SUSPECT",
  SPEED_SUSPECT: "SPEED_SUSPECT",
  NEW_DEVICE: "NEW_DEVICE",
  FOREIGN_IP: "FOREIGN_IP",
  DUPLICATE_PHOTO: "DUPLICATE_PHOTO",
} as const;

/** A check-in needs an active site; leaving (or answering a ping) still works if it was put on hold during the day. */
async function activeSite(tx: Tx | typeof db, projectId: string, kind: Kind) {
  const p = await tx.project.findUnique({
    where: { id: projectId },
    select: { id: true, code: true, name: true, status: true, lat: true, lng: true, radiusM: true },
  });
  if (!p) throw NotFound("المشروع");
  if ((kind === "CHECK_IN" && p.status !== "ACTIVE") || p.lat === null || p.lng === null)
    throw Validation("المشروع مش شغال أو مالوش موقع على الخريطة", [{ message: "PROJECT_NOT_ACTIVE" }]);
  return { ...p, site: { lat: p.lat.toNumber(), lng: p.lng.toNumber() } };
}

// ───────────────────────── challenge ─────────────────────────

/**
 * Arriving needs the site to be one of the person's. Leaving it, or answering a ping there, belongs to the session
 * they already have open: it still works after the office moved them to another team during the day.
 */
async function assertSite(ctx: Ctx, projectId: string, kind: Kind) {
  if (kind !== "CHECK_IN" && can(ctx, "attendance.checkIn", LIST)) {
    const open = await db.attendanceSession.findFirst({
      where: { userId: ctx.userId, projectId, checkOutAt: null },
      select: { id: true },
    });
    if (open) return;
  }
  assertCan(ctx, "attendance.checkIn", { projectId });
}

/** A one-time nonce for the next attempt (online only). Rate-limited per user. */
export async function issueChallenge(ctx: Ctx, raw: { projectId: string; kind: Kind; pingId?: string | null }) {
  const i = challengeInput.parse(raw);
  await assertSite(ctx, i.projectId, i.kind);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('att'), hashtext(${ctx.userId}))`;
    const s = await getSettings(tx, [
      "attendance.nonceTtlSec",
      "attendance.challengesPerMinute",
      "attendance.sampleCount",
    ]);
    const recent = await tx.attendanceChallenge.count({
      where: { userId: ctx.userId, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });
    if (recent >= Number(s["attendance.challengesPerMinute"])) throw RateLimited();
    const p = await activeSite(tx, i.projectId, i.kind);
    let sessionId: string | null = null;
    if (i.kind !== "CHECK_IN") {
      const open = await tx.attendanceSession.findFirst({
        where: { userId: ctx.userId, checkOutAt: null, projectId: i.projectId },
        select: { id: true, workDate: true },
      });
      if (!open) throw Conflict("NO_OPEN_SESSION", "مفيش تشيك إن مفتوح في الموقع ده");
      sessionId = open.id;
      // phase 6: a site engineer writes the day's report before checking out (an earlier day's session just closes)
      if (i.kind === "CHECK_OUT" && (await reportMissingForCheckout(tx, ctx, i.projectId, open.workDate)))
        throw Conflict("REPORT_REQUIRED", "اكتب تقرير النهارده الأول وبعدين اعمل تشيك أوت");
    }
    if (i.kind === "PING") {
      const ping = await tx.locationPing.findUnique({
        where: { id: i.pingId ?? "" },
        select: { sessionId: true, status: true, lateUntil: true },
      });
      if (!ping || ping.sessionId !== sessionId) throw NotFound("طلب تأكيد المكان");
      if (ping.status !== "SENT" || !ping.lateUntil || ping.lateUntil < new Date())
        throw Conflict("PING_CLOSED", "طلب تأكيد المكان اتقفل");
    }
    const nonce = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + Number(s["attendance.nonceTtlSec"]) * 1000);
    await tx.attendanceChallenge.create({
      data: {
        nonce,
        userId: ctx.userId,
        projectId: p.id,
        kind: i.kind,
        pingId: i.kind === "PING" ? i.pingId! : null,
        sessionId,
        expiresAt,
      },
    });
    return {
      nonce,
      expiresAt: expiresAt.toISOString(),
      projectId: p.id,
      radiusM: p.radiusM,
      sampleCount: Number(s["attendance.sampleCount"]),
    };
  });
}

// ───────────────────────── attempts ─────────────────────────

async function replayOf(ctx: Ctx, clientMutationId: string, kind: Kind): Promise<AttemptResult | null> {
  const c = await db.geofenceCheck.findUnique({
    where: { clientMutationId },
    select: {
      userId: true,
      kind: true,
      result: true,
      reasons: true,
      shortfallM: true,
      sessionId: true,
      decidedPing: { select: { status: true } },
    },
  });
  if (!c) return null;
  if (c.userId !== ctx.userId || c.kind !== kind) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
  const rejection = c.reasons.find((r) => REJECTION_CODE[r]);
  return {
    outcome: c.result,
    code: c.result === "REJECTED" ? (REJECTION_CODE[rejection ?? ""] ?? "REJECTED") : null,
    reasons: c.reasons,
    shortfallM: c.shortfallM,
    sessionId: c.sessionId,
    pingStatus: (c.decidedPing?.status as "OK" | "LATE" | undefined) ?? null,
    replay: true,
  };
}

/** Consumes the nonce atomically; returns the reason when it cannot be used. */
async function consumeNonce(tx: Tx, ctx: Ctx, nonce: string, projectId: string, kind: Kind, receivedAt: Date) {
  const rows = await tx.$queryRaw<{ sessionId: string | null; pingId: string | null }[]>`
    UPDATE "AttendanceChallenge" SET "usedAt" = now()
    WHERE "nonce" = ${nonce} AND "userId" = ${ctx.userId} AND "projectId" = ${projectId} AND "kind"::text = ${kind}
      AND "usedAt" IS NULL AND "expiresAt" > ${receivedAt}
    RETURNING "sessionId", "pingId"`;
  if (rows[0]) return { ok: true as const, ...rows[0] };
  const c = await tx.attendanceChallenge.findUnique({
    where: { nonce },
    select: { userId: true, expiresAt: true, usedAt: true },
  });
  const expired = !!c && c.userId === ctx.userId && !c.usedAt && c.expiresAt <= receivedAt;
  return { ok: false as const, reason: expired ? "NONCE_EXPIRED" : "NONCE_INVALID" };
}

async function previousPosition(tx: Tx, userId: string) {
  const last = await tx.geofenceCheck.findFirst({
    where: { userId, result: { not: "REJECTED" } },
    orderBy: { at: "desc" },
    select: { bestLat: true, bestLng: true, at: true },
  });
  return last?.bestLat && last.bestLng
    ? { lat: last.bestLat.toNumber(), lng: last.bestLng.toNumber(), at: last.at.getTime() }
    : null;
}

async function deviceState(tx: Tx, userId: string, deviceId: string | null | undefined) {
  if (!deviceId) return { id: null, known: false, revokedId: null };
  const d = await tx.device.findUnique({
    where: { id: deviceId },
    select: { userId: true, approved: true, revokedAt: true },
  });
  if (!d || d.userId !== userId) return { id: null, known: false, revokedId: null };
  if (d.revokedAt) return { id: null, known: false, revokedId: deviceId };
  await tx.device.update({ where: { id: deviceId }, data: { lastSeenAt: new Date() } });
  return { id: deviceId, known: d.approved, revokedId: null };
}

async function isDuplicatePhoto(tx: Tx, userId: string, hashes: string[]) {
  if (hashes.length === 0) return false;
  const s = await getSettings(tx, ["attendance.duplicatePhotoHamming", "attendance.duplicatePhotoDays"]);
  const since = new Date(Date.now() - Number(s["attendance.duplicatePhotoDays"]) * 86_400_000);
  const recent = await tx.mediaAsset.findMany({
    where: { uploadedById: userId, kind: { in: ["SELFIE", "PHOTO"] }, createdAt: { gte: since }, pHash: { not: null } },
    select: { pHash: true },
    take: 500,
    orderBy: { createdAt: "desc" },
  });
  const limit = Number(s["attendance.duplicatePhotoHamming"]);
  return recent.some((r) => hashes.some((h) => hamming(r.pHash!, h) <= limit));
}

async function mediaRow(
  tx: Tx,
  ctx: Ctx,
  img: StoredImage | null,
  kind: "SELFIE" | "PHOTO",
  projectId: string,
  best: GeoSample | null,
) {
  if (!img) return null;
  const m = await tx.mediaAsset.create({
    data: {
      kind,
      storageKey: img.storageKey,
      thumbKey: img.thumbKey,
      mime: "image/webp",
      sizeBytes: img.sizeBytes,
      width: img.width,
      height: img.height,
      pHash: img.pHash,
      takenAt: new Date(),
      lat: best?.lat ?? null,
      lng: best?.lng ?? null,
      visibility: "INTERNAL",
      uploadedById: ctx.userId,
      projectId,
    },
    select: { id: true },
  });
  return m.id;
}

interface Attempt {
  kind: Kind;
  /** PING: the ping named by the route (used when the nonce cannot be matched). */
  pingId?: string | null;
  input: AttemptInput;
  photos: { selfie: Photo | null; site: Photo | null };
  meta: AttemptMeta;
}

interface AttemptHandlers {
  /**
   * Runs before the evidence row, after the nonce and the geofence passed: returns a rejection code (the attempt is
   * then recorded as REJECTED and committed — every attempt is logged) or null.
   */
  guard: (tx: Tx, nonce: { sessionId: string | null; pingId: string | null }) => Promise<string | null>;
  apply: Apply;
}

type Apply = (
  tx: Tx,
  x: {
    checkId: string;
    best: GeoSample;
    distanceM: number;
    flagged: boolean;
    deviceId: string | null;
    employeeId: string;
    nonce: { sessionId: string | null; pingId: string | null };
  },
) => Promise<{ sessionId: string | null; pingStatus?: "OK" | "LATE"; workDate?: string }>;

/**
 * Shared attempt pipeline: nonce → geofence → guard → evidence (GeofenceCheck + photos) → apply → exceptions → day.
 * `apply` creates the session (check-in), closes it (check-out) or records the ping answer.
 */
async function runAttempt(ctx: Ctx, a: Attempt, h: AttemptHandlers): Promise<AttemptResult> {
  const i = attemptInput.parse(a.input);
  assertCan(ctx, "attendance.checkIn", LIST);
  const replay = await replayOf(ctx, i.clientMutationId, a.kind);
  if (replay) return replay;
  await assertSite(ctx, i.projectId, a.kind);
  const emp = await employeeOfUser(db as unknown as Tx, ctx.userId);
  if (!emp?.isActive) throw Validation("مفيش ملف موظف مربوط بحسابك؛ كلم الإدارة", [{ message: "NO_EMPLOYEE" }]);
  const site = await activeSite(db, i.projectId, a.kind);
  // photos first (outside the transaction); removed again if the transaction fails
  const selfie = a.photos.selfie ? await storeImage(a.photos.selfie.data, a.photos.selfie.mime) : null;
  const sitePhoto = a.photos.site ? await storeImage(a.photos.site.data, a.photos.site.mime) : null;
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('att'), hashtext(${ctx.userId}))`;
        // employee-day locks before any exception row (deriveDay and decideException use the same order);
        // an open session of an earlier day is locked first (ascending dates)
        const openDay = await tx.attendanceSession.findFirst({
          where: { userId: ctx.userId, checkOutAt: null },
          select: { workDate: true },
        });
        const lockDays = [
          ...new Set(
            [openDay?.workDate.toISOString().slice(0, 10), workDateOf(a.meta.receivedAt)].filter(
              (d): d is string => !!d,
            ),
          ),
        ].sort();
        for (const d of lockDays) await lockEmployeeDay(tx, emp.id, d);
        const s = await getSettings(tx, [
          "attendance.maxAccuracyM",
          "attendance.rejectedAttemptsForException",
          "attendance.flagForeignIp",
        ]);
        const samples = sanitizeSamples(i.samples);
        const nonce = await consumeNonce(tx, ctx, i.nonce, i.projectId, a.kind, a.meta.receivedAt);
        const device = await deviceState(tx, ctx.userId, i.deviceId);
        const outcome = nonce.ok
          ? evaluateCheck({
              samples,
              site: site.site,
              radiusM: site.radiusM,
              serverNowMs: a.meta.receivedAt.getTime(),
              maxAccuracyM: Number(s["attendance.maxAccuracyM"]),
              previous: await previousPosition(tx, ctx.userId),
              knownDevice: device.known,
            })
          : null;
        const reasons: string[] = nonce.ok ? [...outcome!.reasons] : [nonce.reason];
        let result = nonce.ok ? outcome!.result : "REJECTED";
        if (
          nonce.ok &&
          result !== "REJECTED" &&
          (await isDuplicatePhoto(
            tx,
            ctx.userId,
            [selfie?.pHash, sitePhoto?.pHash].filter((h): h is string => !!h),
          ))
        ) {
          reasons.push("DUPLICATE_PHOTO");
          result = "FLAGGED";
        }
        // a check-in or check-out from an address registered outside Egypt: marked for review, never refused
        if (
          nonce.ok &&
          result !== "REJECTED" &&
          a.kind !== "PING" &&
          s["attendance.flagForeignIp"] &&
          isEgyptianIp(a.meta.ip) === false
        ) {
          reasons.push("FOREIGN_IP");
          result = "FLAGGED";
        }
        if (nonce.ok && result !== "REJECTED") {
          const blocked = await h.guard(tx, { sessionId: nonce.sessionId, pingId: nonce.pingId });
          if (blocked) {
            reasons.push(blocked);
            result = "REJECTED";
          }
        }
        const best = outcome?.best ?? null;
        const selfieId = await mediaRow(tx, ctx, selfie, "SELFIE", i.projectId, best);
        const siteId = await mediaRow(tx, ctx, sitePhoto, "PHOTO", i.projectId, best);
        const check = await tx.geofenceCheck.create({
          data: {
            userId: ctx.userId,
            projectId: i.projectId,
            kind: a.kind,
            pingId: a.kind === "PING" ? (nonce.ok ? nonce.pingId : await ownPing(tx, ctx.userId, a.pingId)) : null,
            result,
            reasons,
            samples: samples as unknown as object,
            rules: {
              radiusM: site.radiusM,
              maxAccuracyM: Number(s["attendance.maxAccuracyM"]),
              allowanceCapM: 50,
              freshnessSec: 30,
            },
            bestLat: best?.lat ?? null,
            bestLng: best?.lng ?? null,
            bestAccuracy: best?.accuracy ?? null,
            distanceM: outcome?.distanceM ?? null,
            shortfallM: outcome?.outsideByM ?? null,
            deviceId: device.id,
            ip: a.meta.ip ?? null,
            userAgent: a.meta.userAgent?.slice(0, 500) ?? null,
            nonce: i.nonce,
            selfieAssetId: selfieId,
            sitePhotoAssetId: siteId,
            clientMutationId: i.clientMutationId,
          },
          select: { id: true },
        });
        let workDate = workDateOf(a.meta.receivedAt);
        if (result === "REJECTED") {
          // one exception per user/day/kind once the rejections pile up (phase 5 Q7)
          const kind = reasons.includes("OUTSIDE_FENCE")
            ? "OUTSIDE_FENCE_ATTEMPT"
            : reasons.includes("POOR_ACCURACY")
              ? "POOR_ACCURACY"
              : null;
          if (kind) {
            const n = await tx.geofenceCheck.count({
              where: {
                userId: ctx.userId,
                result: "REJECTED",
                at: { gte: cairoTimeToUtc(workDate, "00:00") },
                reasons: { has: kind === "POOR_ACCURACY" ? "POOR_ACCURACY" : "OUTSIDE_FENCE" },
              },
            });
            if (n >= Number(s["attendance.rejectedAttemptsForException"]))
              await raiseException(tx, {
                employeeId: emp.id,
                workDate,
                kind,
                dedupeKey: `${kind}:${emp.id}:${workDate}`,
                severity: 2,
                projectId: i.projectId,
                sourceType: "GeofenceCheck",
                sourceId: check.id,
                detail: { attempts: n, shortfallM: outcome?.outsideByM ?? null },
              });
            await refreshDayCount(tx, emp.id, workDate);
          }
          const rejection = reasons.find((r) => REJECTION_CODE[r]) ?? "REJECTED";
          return {
            outcome: "REJECTED" as const,
            code: REJECTION_CODE[rejection] ?? rejection,
            reasons,
            shortfallM: outcome?.outsideByM ?? null,
            sessionId: null,
            replay: false,
          };
        }
        const pass = await h.apply(tx, {
          checkId: check.id,
          best: best!,
          distanceM: outcome!.distanceM!,
          flagged: result === "FLAGGED",
          deviceId: device.id,
          employeeId: emp.id,
          nonce: { sessionId: nonce.ok ? nonce.sessionId : null, pingId: nonce.ok ? nonce.pingId : null },
        });
        if (pass.workDate) workDate = pass.workDate;
        if (pass.sessionId) {
          if (a.kind !== "PING")
            await tx.geofenceCheck.update({ where: { id: check.id }, data: { sessionId: pass.sessionId } });
          for (const mid of [selfieId, siteId].filter((x): x is string => !!x))
            await tx.mediaAsset.update({
              where: { id: mid },
              data:
                a.kind === "PING"
                  ? { pingId: nonce.ok ? nonce.pingId : null }
                  : { attendanceSessionId: pass.sessionId },
            });
        }
        for (const r of reasons) {
          const kind = FLAG_KIND[r as keyof typeof FLAG_KIND];
          if (!kind) continue;
          await raiseException(tx, {
            employeeId: emp.id,
            workDate,
            kind,
            dedupeKey:
              kind === "FOREIGN_IP"
                ? `FOREIGN_IP:${emp.id}:${workDate}`
                : kind === "NEW_DEVICE" && device.id
                  ? `NEW_DEVICE:${device.id}`
                  : kind === "NEW_DEVICE" && device.revokedId
                    ? // a refused phone used again is told to the office again, once a day
                      `NEW_DEVICE:${device.revokedId}:${workDate}`
                    : `${kind}:${check.id}`,
            severity: kind === "NEW_DEVICE" ? 2 : 1,
            projectId: i.projectId,
            sourceType: "GeofenceCheck",
            sourceId: check.id,
            detail: { checkId: check.id, deviceId: device.id },
          });
        }
        // a session of an earlier day (checked out the next morning) derives that day as final
        await deriveDayInTx(tx, emp.id, workDate, { final: workDate < workDateOf(a.meta.receivedAt) });
        await audit(tx, {
          actorId: ctx.userId,
          action:
            a.kind === "CHECK_OUT"
              ? "attendance.checkOut"
              : a.kind === "PING"
                ? "attendance.ping"
                : "attendance.checkIn",
          entityType: "GeofenceCheck",
          entityId: check.id,
          after: { kind: a.kind, result, reasons, projectId: i.projectId },
        });
        return {
          outcome: result,
          code: null,
          reasons,
          shortfallM: null,
          sessionId: pass.sessionId,
          pingStatus: pass.pingStatus ?? null,
          replay: false,
        };
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    await discardStored([selfie, sitePhoto]);
    if ((e as { code?: string })?.code === "P2002") {
      const again = await replayOf(ctx, i.clientMutationId, a.kind);
      if (again) return again;
    }
    throw e;
  }
}

/** The route's ping, only when it belongs to the caller (a failed attempt never lands on someone else's ping). */
async function ownPing(tx: Tx, userId: string, pingId: string | null | undefined) {
  if (!pingId) return null;
  const p = await tx.locationPing.findFirst({ where: { id: pingId, session: { userId } }, select: { id: true } });
  return p?.id ?? null;
}

/** Closes a forgotten session of an earlier day at its auto-close time (phase 5 Q15). */
async function autoCloseSession(
  tx: Tx,
  s: { id: string; userId: string; projectId: string; workDate: Date; checkInAt: Date },
  employeeId: string | null,
) {
  const set = await getSettings(tx, ["attendance.autoCloseAt"]);
  const workDate = s.workDate.toISOString().slice(0, 10);
  const closeAt = cairoTimeToUtc(workDate, String(set["attendance.autoCloseAt"]));
  const checkOutAt = closeAt > s.checkInAt ? closeAt : s.checkInAt;
  const n = await tx.attendanceSession.updateMany({
    where: { id: s.id, checkOutAt: null },
    data: { checkOutAt, autoClosed: true },
  });
  if (n.count === 0) return;
  await cancelOpenPings(tx, s.id);
  if (employeeId) {
    await raiseException(tx, {
      employeeId,
      workDate,
      kind: "NO_CHECKOUT",
      dedupeKey: `NO_CHECKOUT:${s.id}`,
      severity: 2,
      projectId: s.projectId,
      sourceType: "AttendanceSession",
      sourceId: s.id,
    });
    await deriveDayInTx(tx, employeeId, workDate, { final: true });
  }
}

/** Check-out needs the day's written report for site engineers when `attendance.checkoutRequiresReport` is on. */
async function reportMissingForCheckout(tx: Tx, ctx: Ctx, projectId: string, workDate: Date) {
  // somebody taken off the site during the day can't write its report any more
  if (ctx.role !== "SITE_ENGINEER" || !(ctx.projectIds ?? []).includes(projectId)) return false;
  if (workDate.toISOString().slice(0, 10) < todayCairo()) return false;
  const s = await getSettings(tx, ["attendance.checkoutRequiresReport"]);
  if (!s["attendance.checkoutRequiresReport"]) return false;
  return !(await hasWrittenReport(tx, ctx.userId, projectId, workDate));
}

/** Unanswered pings of a session that closes are cancelled (checking out at the site proves presence). */
export async function cancelOpenPings(tx: Tx, sessionId: string) {
  await tx.locationPing.updateMany({
    where: { sessionId, status: { in: ["SCHEDULED", "SENT"] } },
    data: { status: "CANCELLED" },
  });
}

export async function checkIn(
  ctx: Ctx,
  input: AttemptInput,
  photos: { selfie: Photo | null; site: Photo | null },
  meta: AttemptMeta,
) {
  if (!photos.selfie || !photos.site) throw Validation("لازم سيلفي وصورة للموقع", [{ message: "PHOTOS_REQUIRED" }]);
  const today = workDateOf(meta.receivedAt);
  return runAttempt(
    ctx,
    { kind: "CHECK_IN", input, photos, meta },
    {
      guard: async (tx) => {
        const open = await tx.attendanceSession.findFirst({
          where: { userId: ctx.userId, checkOutAt: null },
          select: { workDate: true },
        });
        return open && open.workDate.toISOString().slice(0, 10) >= today ? "ALREADY_CHECKED_IN" : null;
      },
      apply: async (tx, x) => {
        // a forgotten session of an earlier day closes at its auto-close time first (phase 5 Q15)
        const stale = await tx.attendanceSession.findFirst({
          where: { userId: ctx.userId, checkOutAt: null },
          select: { id: true, userId: true, projectId: true, workDate: true, checkInAt: true },
        });
        if (stale) await autoCloseSession(tx, stale, x.employeeId);
        const session = await tx.attendanceSession.create({
          data: {
            userId: ctx.userId,
            projectId: input.projectId,
            workDate: asDbDate(today),
            checkInAt: meta.receivedAt,
            checkInLat: x.best.lat,
            checkInLng: x.best.lng,
            checkInAccuracy: x.best.accuracy,
            checkInDistance: x.distanceM,
            checkInDeviceId: x.deviceId,
            flagged: x.flagged,
            clientMutationId: input.clientMutationId,
          },
          select: { id: true },
        });
        await planPingsForSession(tx, session.id);
        return { sessionId: session.id, workDate: today };
      },
    },
  );
}

export async function checkOut(
  ctx: Ctx,
  input: AttemptInput,
  photos: { selfie: Photo | null; site: Photo | null },
  meta: AttemptMeta,
) {
  if (!photos.site) throw Validation("لازم صورة للموقع", [{ message: "PHOTOS_REQUIRED" }]);
  const today = workDateOf(meta.receivedAt);
  return runAttempt(
    ctx,
    { kind: "CHECK_OUT", input, photos, meta },
    {
      guard: async (tx, nonce) => {
        if (!nonce.sessionId) return "NO_OPEN_SESSION";
        const rows = await tx.$queryRaw<{ checkOutAt: Date | null; userId: string }[]>`
        SELECT "checkOutAt", "userId" FROM "AttendanceSession" WHERE "id" = ${nonce.sessionId} FOR UPDATE`;
        if (!rows[0] || rows[0].userId !== ctx.userId) return "NO_OPEN_SESSION";
        if (rows[0].checkOutAt) return "ALREADY_CHECKED_OUT";
        const s = await tx.attendanceSession.findUniqueOrThrow({
          where: { id: nonce.sessionId },
          select: { workDate: true },
        });
        return (await reportMissingForCheckout(tx, ctx, input.projectId, s.workDate)) ? "REPORT_REQUIRED" : null;
      },
      apply: async (tx, x) => {
        const sessionId = x.nonce.sessionId!;
        const s = await tx.attendanceSession.findUniqueOrThrow({
          where: { id: sessionId },
          select: { id: true, userId: true, projectId: true, workDate: true, checkInAt: true },
        });
        const workDate = s.workDate.toISOString().slice(0, 10);
        if (workDate < today) {
          // checking out the next day: the session belongs to its own day and closes at that day's auto-close time
          await autoCloseSession(tx, s, x.employeeId);
          return { sessionId, workDate };
        }
        await tx.attendanceSession.update({
          where: { id: sessionId },
          data: {
            checkOutAt: meta.receivedAt,
            checkOutLat: x.best.lat,
            checkOutLng: x.best.lng,
            checkOutAccuracy: x.best.accuracy,
            checkOutDistance: x.distanceM,
            checkOutClientMutationId: input.clientMutationId,
            ...(x.flagged ? { flagged: true } : {}),
          },
        });
        await cancelOpenPings(tx, sessionId);
        return { sessionId, workDate };
      },
    },
  );
}

/** Answer to a "أكد مكانك" ping: the first passing answer decides OK (≤ okUntil) or LATE (≤ lateUntil). */
export async function respondToPing(
  ctx: Ctx,
  pingId: string,
  input: AttemptInput,
  photos: { site: Photo | null },
  meta: AttemptMeta,
) {
  if (!photos.site) throw Validation("لازم صورة للموقع", [{ message: "PHOTOS_REQUIRED" }]);
  return runAttempt(
    ctx,
    { kind: "PING", pingId, input, photos: { selfie: null, site: photos.site }, meta },
    {
      guard: async (tx, nonce) => {
        if (nonce.pingId !== pingId) return "PING_CLOSED";
        const rows = await tx.$queryRaw<{ status: string; lateUntil: Date | null }[]>`
        SELECT "status"::text AS "status", "lateUntil" FROM "LocationPing" WHERE "id" = ${pingId} FOR UPDATE`;
        const p = rows[0];
        return !p || p.status !== "SENT" || !p.lateUntil || meta.receivedAt > p.lateUntil ? "PING_CLOSED" : null;
      },
      apply: async (tx, x) => {
        const p = await tx.locationPing.findUniqueOrThrow({
          where: { id: pingId },
          select: { okUntil: true, sessionId: true, session: { select: { workDate: true } } },
        });
        const status = meta.receivedAt <= p.okUntil! ? "OK" : "LATE";
        await tx.locationPing.update({
          where: { id: pingId },
          data: { status, respondedAt: meta.receivedAt, checkId: x.checkId },
        });
        const workDate = p.session.workDate.toISOString().slice(0, 10);
        if (status === "LATE")
          await raiseException(tx, {
            employeeId: x.employeeId,
            workDate,
            kind: "PING_LATE",
            dedupeKey: `PING_LATE:${pingId}`,
            severity: 1,
            projectId: input.projectId,
            sourceType: "LocationPing",
            sourceId: pingId,
          });
        return { sessionId: p.sessionId, pingStatus: status, workDate };
      },
    },
  );
}

// ───────────────────────── staff ─────────────────────────

/** A manager closes a session without a position (forgotten check-out reported by phone), with a reason. */
export async function closeSessionAsManager(ctx: Ctx, raw: { sessionId: string; reason: string }) {
  assertCan(ctx, "attendance.manage");
  const i = closeSessionInput.parse(raw);
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; userId: string; checkOutAt: Date | null; workDate: Date }[]>`
      SELECT "id", "userId", "checkOutAt", "workDate" FROM "AttendanceSession" WHERE "id" = ${i.sessionId} FOR UPDATE`;
    const s = rows[0];
    if (!s) throw NotFound("الجلسة");
    if (s.checkOutAt) throw Conflict("ALREADY_CHECKED_OUT", "اتعمل تشيك أوت قبل كده");
    const set = await getSettings(tx, ["attendance.autoCloseAt"]);
    const day = s.workDate.toISOString().slice(0, 10);
    const dayEnd = cairoTimeToUtc(day, String(set["attendance.autoCloseAt"]));
    const sess = await tx.attendanceSession.findUniqueOrThrow({ where: { id: s.id }, select: { checkInAt: true } });
    const now = new Date();
    const closeAt = new Date(Math.max(sess.checkInAt.getTime(), Math.min(now.getTime(), dayEnd.getTime())));
    await tx.attendanceSession.update({
      where: { id: s.id },
      data: { checkOutAt: closeAt, closedById: ctx.userId, closeReason: i.reason },
    });
    await cancelOpenPings(tx, s.id);
    const emp = await employeeOfUser(tx, s.userId);
    const workDate = s.workDate.toISOString().slice(0, 10);
    if (emp) await deriveDayInTx(tx, emp.id, workDate, { final: workDate < todayCairo() });
    await audit(tx, {
      actorId: ctx.userId,
      action: "attendance.close",
      entityType: "AttendanceSession",
      entityId: s.id,
      after: { reason: i.reason },
    });
    return { ok: true };
  });
}

/**
 * HR decides an exception once: CONFIRM (reaches payroll), DISMISS, or LEAVE / MISSION (a leave record for the day,
 * then the day is recomputed). On a NEW_DEVICE, DISMISS is "approve the phone" and CONFIRM refuses it (revoked).
 */
export async function decideException(
  ctx: Ctx,
  raw: {
    exceptionId: string;
    resolution: "CONFIRM" | "DISMISS" | "LEAVE" | "MISSION";
    leaveType?: "ANNUAL" | "SICK" | "UNPAID";
    note?: string | null;
  },
) {
  assertCan(ctx, "attendance.reviewExceptions");
  const i = decideExceptionInput.parse(raw);
  return db.$transaction(async (tx) => {
    // lock order: employee-day (as deriveDay) before the exception row
    const head = await tx.attendanceException.findUnique({
      where: { id: i.exceptionId },
      select: { employeeId: true, workDate: true },
    });
    if (!head) throw NotFound("الاستثناء");
    await lockEmployeeDay(tx, head.employeeId, head.workDate.toISOString().slice(0, 10));
    const rows = await tx.$queryRaw<
      { id: string; status: string; employeeId: string; workDate: Date; kind: string; detail: unknown }[]
    >`
      SELECT "id", "status"::text AS "status", "employeeId", "workDate", "kind"::text AS "kind", "detail"
      FROM "AttendanceException" WHERE "id" = ${i.exceptionId} FOR UPDATE`;
    const e = rows[0];
    if (!e) throw NotFound("الاستثناء");
    if (e.status !== "OPEN") throw Conflict("EXCEPTION_DECIDED", "الاستثناء ده اتقرر قبل كده");
    if (ctx.role !== "OWNER") {
      const own = await tx.employee.findUnique({ where: { id: e.employeeId }, select: { userId: true } });
      if (own?.userId === ctx.userId) throw Conflict("OWN_EXCEPTION", "مينفعش تقرر في استثناء بتاعك");
    }
    const workDate = e.workDate.toISOString().slice(0, 10);
    const now = new Date();
    // a whole-day leave/mission only covers whole-day problems; late/early are simply excused
    // (a forgotten punch or check-out on a day with attendance is excused, never booked as a day of leave)
    const wholeDay = e.kind === "ABSENCE";
    if ((i.resolution === "LEAVE" || i.resolution === "MISSION") && wholeDay) {
      await tx.leaveRecord.create({
        data: {
          employeeId: e.employeeId,
          from: e.workDate,
          to: e.workDate,
          type: i.resolution === "MISSION" ? "MISSION" : (i.leaveType ?? "ANNUAL"),
          note: i.note,
          createdById: ctx.userId,
          sourceExceptionId: e.id,
        },
      });
    }
    const deviceId = e.kind === "NEW_DEVICE" ? (e.detail as { deviceId?: string } | null)?.deviceId : null;
    if (deviceId && i.resolution === "DISMISS") {
      const n = await tx.device.updateMany({
        where: { id: deviceId, revokedAt: null },
        data: { approved: true, approvedById: ctx.userId, approvedAt: now },
      });
      if (n.count === 0) throw Conflict("DEVICE_REVOKED", "الموبايل ده اتلغى قبل كده");
      await audit(tx, { actorId: ctx.userId, action: "device.approve", entityType: "Device", entityId: deviceId });
    }
    // refusing a phone revokes it, so its next use is reported again instead of staying silently flagged
    if (deviceId && i.resolution === "CONFIRM") await revokeDeviceInTx(tx, ctx, deviceId);
    await tx.attendanceException.update({
      where: { id: e.id },
      data: {
        status: i.resolution === "CONFIRM" ? "CONFIRMED" : "DISMISSED",
        resolutionKind: i.resolution,
        resolvedById: ctx.userId,
        resolvedAt: now,
        resolution: i.note,
      },
    });
    await deriveDayInTx(tx, e.employeeId, workDate, { final: workDate < todayCairo() });
    await audit(tx, {
      actorId: ctx.userId,
      action: "attendance.exception.decide",
      entityType: "AttendanceException",
      entityId: e.id,
      after: { resolution: i.resolution, note: i.note },
    });
    return { ok: true };
  });
}

// ───────────────────────── devices ─────────────────────────

/**
 * Server-issued device id (phase 5 Q6), one per person per phone. The phone sends the ids it remembers: the caller's
 * own live one is returned, anyone else's (or a revoked one) is not, and a new device is registered instead. Only a
 * person's very first device is approved by itself; later ones raise NEW_DEVICE at check-in.
 */
export async function registerDevice(
  ctx: Ctx,
  input: { label?: string | null; userAgent?: string | null; known?: string[] },
) {
  assertCan(ctx, "attendance.checkIn", { list: true });
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('dev'), hashtext(${ctx.userId}))`;
    const known = input.known ?? [];
    if (known.length) {
      const mine = await tx.device.findMany({
        where: { id: { in: known }, userId: ctx.userId, revokedAt: null },
        select: { id: true, approved: true },
      });
      const found = known.map((k) => mine.find((d) => d.id === k)).find((d) => !!d);
      if (found) return { deviceId: found.id, approved: found.approved };
    }
    const live = await tx.device.count({ where: { userId: ctx.userId, revokedAt: null } });
    if (live >= 5) throw Conflict("TOO_MANY_DEVICES", "عندك أجهزة كتير متسجلة؛ كلم الإدارة");
    const first = (await tx.device.count({ where: { userId: ctx.userId } })) === 0;
    const d = await tx.device.create({
      data: {
        userId: ctx.userId,
        label: input.label ?? null,
        userAgent: input.userAgent?.slice(0, 500) ?? null,
        approved: first,
        approvedAt: first ? new Date() : null,
      },
      select: { id: true, approved: true },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "device.register",
      entityType: "Device",
      entityId: d.id,
      after: { approved: d.approved },
    });
    return { deviceId: d.id, approved: d.approved };
  });
}

// ───────────────────────── morning status ─────────────────────────

/**
 * One status per site per day (last write wins). Judged on the device capture time, clamped to server time and
 * the same work date; after the window it is accepted and marked late (phase 5 Q13).
 */
export async function postMorningStatus(ctx: Ctx, raw: MorningInput) {
  const i = morningInput.parse(raw);
  assertCan(ctx, "attendance.morningPost", { projectId: i.projectId });
  if (ctx.role === "STOREKEEPER") {
    const member = await db.projectMember.findUnique({
      where: { projectId_userId: { projectId: i.projectId, userId: ctx.userId } },
    });
    if (!member) throw Validation("حالة الصبح بيبعتها فريق الموقع", [{ message: "NOT_SITE_MEMBER" }]);
  }
  if (i.clientMutationId) {
    const prev = await db.morningStatus.findUnique({
      where: { clientMutationId: i.clientMutationId },
      select: { id: true, postedById: true, late: true },
    });
    if (prev) {
      if (prev.postedById !== ctx.userId) throw Conflict("DUPLICATE_MUTATION", "رقم العملية ده مستخدم قبل كده");
      return { morningStatusId: prev.id, replay: true, late: prev.late };
    }
  }
  return db.$transaction(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: i.projectId }, select: { status: true } });
    if (!p) throw NotFound("المشروع");
    if (p.status !== "ACTIVE") throw Validation("المشروع مش شغال", [{ message: "PROJECT_NOT_ACTIVE" }]);
    const now = new Date();
    let captured = i.capturedAt ? new Date(i.capturedAt) : now;
    if (captured > now) captured = now;
    // a status keeps the day it was written on: one that waited overnight for signal is yesterday's, not today's
    const today = workDateOf(now);
    const workDate = workDateOf(captured);
    if (workDate < addDays(today, -1))
      throw Validation("حالة الصبح دي اتكتبت من أكتر من يوم ومينفعش تتسجل", [{ message: "MORNING_TOO_OLD" }]);
    const s = await getSettings(tx, ["attendance.morningWindow"]);
    const w = s["attendance.morningWindow"] as { from: string; to: string };
    const late = workDate < today || captured > cairoTimeToUtc(workDate, w.to);
    const data = {
      status: i.status,
      note: i.note,
      late,
      postedById: ctx.userId,
      postedAt: now,
      capturedAt: captured,
      clientMutationId: i.clientMutationId ?? null,
    };
    const row = await tx.morningStatus.upsert({
      where: { projectId_workDate: { projectId: i.projectId, workDate: asDbDate(workDate) } },
      create: { projectId: i.projectId, workDate: asDbDate(workDate), ...data },
      update: data,
      select: { id: true },
    });
    if (i.mediaIds.length || i.mediaRefs.length) {
      // a photo is named by its id, or by the key the phone queued it with when there was no signal
      await tx.mediaAsset.updateMany({
        where: {
          OR: [{ id: { in: i.mediaIds } }, { clientMutationId: { in: i.mediaRefs } }],
          uploadedById: ctx.userId,
          projectId: i.projectId,
          kind: "PHOTO",
        },
        data: { morningStatusId: row.id },
      });
    }
    // a silent-site exception for today closes itself once someone posts
    const engineers = await tx.projectMember.findMany({
      where: { projectId: i.projectId, role: "SITE_ENGINEER" },
      select: { user: { select: { employee: { select: { id: true } } } } },
    });
    for (const e of engineers)
      if (e.user.employee)
        await clearForDay(
          tx,
          e.user.employee.id,
          workDate,
          `SILENT_SITE:${i.projectId}:${workDate}:${e.user.employee.id}`,
          "اتبعتت حالة الموقع",
        );
    await audit(tx, {
      actorId: ctx.userId,
      action: "attendance.morning",
      entityType: "MorningStatus",
      entityId: row.id,
      after: { status: i.status, late },
    });
    return { morningStatusId: row.id, replay: false, late };
  });
}
