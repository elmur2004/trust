/**
 * In-transaction report primitives shared by reports and tasks (no service imports here, so tasks can use it).
 * Lock order everywhere: advisory key ('report', site:author:day) → report row → task rows.
 */
import "server-only";
import type { Tx } from "@/lib/db";
import { Conflict } from "@/lib/errors";
import { asDbDate, cairoTimeToUtc } from "@/lib/time";
import { getSettings } from "@/modules/settings/service";
import { reportFlags, type TaskStatus } from "@/modules/tasks/rules";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Reports are per (site, author, day); serialise writers of one report (submit vs. MISSING job vs. review). */
export async function lockReportKey(tx: Tx, projectId: string, authorId: string, workDate: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('report'), hashtext(${`${projectId}:${authorId}:${workDate}`}))`;
}

/** Flags of one report from its tasks, photos, sessions and attendance (Q7). */
export async function computeFlags(tx: Tx, reportId: string) {
  const r = await tx.dailyReport.findUniqueOrThrow({
    where: { id: reportId },
    select: { id: true, status: true, isLate: true, authorId: true, projectId: true, workDate: true },
  });
  if (r.status !== "SUBMITTED" && r.status !== "INCOMPLETE") return [];
  const s = await getSettings(tx, [
    "attendance.duplicatePhotoHamming",
    "attendance.duplicatePhotoDays",
    "reports.overQtyFactor",
  ]);
  const tasks = await tx.task.findMany({
    where: { dailyReportId: r.id, status: { not: "CANCELLED" } },
    select: { status: true, expectedQty: true, doneQty: true, addedBySelf: true, id: true },
  });
  const photos = await tx.mediaAsset.findMany({
    where: { OR: [{ dailyReportId: r.id }, { taskId: { in: tasks.map((t) => t.id) } }] },
    select: { id: true, pHash: true, takenAt: true },
  });
  const since = new Date(r.workDate.getTime() - Number(s["attendance.duplicatePhotoDays"]) * 86_400_000);
  const earlier = await tx.mediaAsset.findMany({
    where: {
      uploadedById: r.authorId,
      kind: "PHOTO",
      pHash: { not: null },
      createdAt: { gte: since, lt: cairoTimeToUtc(day(r.workDate), "00:00") },
    },
    select: { pHash: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const sessions = await tx.attendanceSession.findMany({
    where: { userId: r.authorId, projectId: r.projectId, workDate: r.workDate },
    select: { checkInAt: true, checkOutAt: true, flagged: true },
  });
  const emp = await tx.employee.findUnique({ where: { userId: r.authorId }, select: { id: true } });
  const openExceptions = emp
    ? await tx.attendanceException.count({ where: { employeeId: emp.id, workDate: r.workDate, status: "OPEN" } })
    : 0;
  return reportFlags({
    status: r.status,
    isLate: r.isLate,
    tasks: tasks.map((t) => ({
      status: t.status as TaskStatus,
      expectedQty: t.expectedQty?.toString() ?? null,
      doneQty: t.doneQty?.toString() ?? null,
      addedBySelf: t.addedBySelf,
    })),
    photos: photos.map((p) => ({ pHash: p.pHash, takenAt: p.takenAt })),
    earlierHashes: earlier.map((e) => e.pHash!),
    hammingLimit: Number(s["attendance.duplicatePhotoHamming"]),
    overQtyFactor: String(s["reports.overQtyFactor"]),
    sessions: sessions.map((x) => ({ from: x.checkInAt, to: x.checkOutAt })),
    attendanceFlagged: sessions.some((x) => x.flagged) || openExceptions > 0,
  });
}

/**
 * The day's report of one person at one site, under the report key lock: null when none exists; 409 when it is
 * already reviewed (a reviewed day takes no new tasks or changes).
 */
export async function openDayReport(tx: Tx, projectId: string, authorId: string, workDate: string) {
  await lockReportKey(tx, projectId, authorId, workDate);
  const r = await tx.dailyReport.findUnique({
    where: { projectId_authorId_workDate: { projectId, authorId, workDate: asDbDate(workDate) } },
    select: { id: true, status: true },
  });
  if (r && (r.status === "ACCEPTED" || r.status === "REJECTED"))
    throw Conflict("REPORT_REVIEWED", "تقرير اليوم ده اتراجع؛ مينفعش يتعدل");
  return r;
}

/** Recompute and store the flags of a written (SUBMITTED/INCOMPLETE) report after its tasks changed. */
export async function refreshFlags(tx: Tx, reportId: string) {
  const flags = await computeFlags(tx, reportId);
  await tx.dailyReport.updateMany({
    where: { id: reportId, status: { in: ["SUBMITTED", "INCOMPLETE"] } },
    data: { flags },
  });
  return flags;
}
