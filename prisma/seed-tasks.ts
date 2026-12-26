/**
 * Phase 6 seed: villa tasks over the seeded attendance days (through the services where the day allows), a daily
 * recurring "تنظيف الموقع", reports in every state (accepted, rejected, incomplete waiting, missing), progress photos
 * and four of them published to the client. Idempotent: skipped when the villa already has tasks.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import { addDays, asDbDate, todayCairo } from "../src/lib/time";
import { publishToClient } from "../src/modules/media/gallery";
import { uploadImage } from "../src/modules/media/service";
import { computeFlags } from "../src/modules/reports/core";
import { markMissing, reviewReport } from "../src/modules/reports/service";
import { createTask, createTemplate, fieldTask } from "../src/modules/tasks/service";

const img = (k: number) =>
  sharp({
    create: {
      width: 640,
      height: 480,
      channels: 3,
      background: { r: 140 + ((k * 23) % 90), g: 120 + ((k * 37) % 80), b: 90 },
    },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect x="${40 + k * 17}" y="${60 + k * 11}" width="220" height="160" fill="#3d3a33"/><rect x="${300 - k * 9}" y="${220 + k * 5}" width="180" height="120" fill="#e9e1cf"/></svg>`,
        ),
      },
    ])
    .jpeg()
    .toBuffer();

export async function seedTasks(db: PrismaClient) {
  const villa = await db.project.findUnique({
    where: { code: "PRJ-2026-0001" },
    select: { id: true, acceptedVersionId: true },
  });
  const shaimaa = await db.user.findUnique({ where: { username: "shaimaa" }, select: { id: true } });
  const mahmoud = await db.user.findUnique({ where: { username: "mahmoud" }, select: { id: true } });
  if (!villa || !shaimaa || !mahmoud) return { seeded: false };
  if ((await db.task.count({ where: { projectId: villa.id } })) > 0) return { seeded: false };
  const manager: Ctx = { userId: mahmoud.id, role: "MANAGER" };
  const eng: Ctx = { userId: shaimaa.id, role: "SITE_ENGINEER", projectIds: [villa.id] };

  const sessions = await db.attendanceSession.findMany({
    where: { userId: shaimaa.id, projectId: villa.id },
    select: { workDate: true },
    orderBy: { workDate: "asc" },
  });
  // seeded history only (today belongs to whoever checks in now)
  const days = [...new Set(sessions.map((s) => s.workDate.toISOString().slice(0, 10)))]
    .filter((d) => d < todayCairo())
    .slice(-4);
  const line = villa.acceptedVersionId
    ? await db.estimateLine.findFirst({
        where: { versionId: villa.acceptedVersionId },
        orderBy: { sortOrder: "asc" },
        select: { id: true },
      })
    : null;
  const assignment = await db.contractorAssignment.findFirst({
    where: { projectId: villa.id },
    select: { contractorId: true },
  });

  await createTemplate(manager, {
    projectId: villa.id,
    title: "تنظيف الموقع آخر اليوم",
    clientLabel: "تنظيف الموقع",
    recurrence: "DAILY",
    startsOn: days[0] ?? todayCairo(),
  });
  // a weekly one with a checklist (the daily cleaning above stays plain: it is finished with one photo on site)
  await createTemplate(manager, {
    projectId: villa.id,
    title: "مراجعة أمان الموقع",
    description: "قبل ما الصنايعية تبدأ",
    recurrence: "WEEKLY:6",
    priority: 1,
    checklist: ["اللوحة العمومية", "السقالات", "طفاية الحريق"],
    startsOn: days[0] ?? todayCairo(),
  });

  let shot = 0;
  const photo = async (day: string) => {
    shot += 1;
    const r = await uploadImage(eng, {
      data: await img(shot),
      mime: "image/jpeg",
      kind: "PHOTO",
      projectId: villa.id,
      clientMutationId: randomUUID(),
      takenAt: `${day}T10:${String(shot % 60).padStart(2, "0")}:00.000Z`, // around noon Cairo, inside the session
    });
    return r.mediaId;
  };
  const m = () => ({ clientMutationId: randomUUID() });
  const reports: string[] = [];
  for (const [k, d] of days.entries()) {
    const main = await createTask(manager, {
      projectId: villa.id,
      assigneeId: shaimaa.id,
      workDate: d,
      title: k % 2 ? "محارة حوائط الدور الأول" : "محارة حوائط الصالة",
      clientLabel: k % 2 ? "محارة الدور الأول" : "محارة الصالة",
      expectedQty: "40",
      estimateLineId: line?.id ?? null,
      contractorId: assignment?.contractorId ?? null,
    });
    const second = await createTask(manager, {
      projectId: villa.id,
      assigneeId: shaimaa.id,
      workDate: d,
      title: "تأسيس كهربا المطبخ",
      clientLabel: "تأسيس كهربا المطبخ",
      // the last day stays unfinished: it shows the checklist and the urgent chip
      ...(k === days.length - 1
        ? {
            priority: 1,
            description: "نقط الحوض والبوتاجاز",
            checklist: ["تكسير المسارات", "مد الخراطيم", "تركيب العلب"],
          }
        : {}),
    });
    if (k === days.length - 1) continue; // the last day stays without a report → MISSING
    await fieldTask(eng, main.taskId, { op: "start", ...m() });
    await fieldTask(eng, main.taskId, {
      op: "complete",
      doneQty: k === 1 ? "38" : "40",
      photoIds: [await photo(d), await photo(d)],
      ...m(),
    });
    if (k === 2) await fieldTask(eng, second.taskId, { op: "block", reason: "سلك الكهربا ماوصلش من المورد", ...m() });
    else await fieldTask(eng, second.taskId, { op: "complete", photoIds: [await photo(d)], ...m() });
    // past days are written directly (the field app only writes today and the two days before)
    const r = await db.dailyReport.create({
      data: {
        projectId: villa.id,
        authorId: shaimaa.id,
        workDate: asDbDate(d),
        status: k === 2 ? "INCOMPLETE" : "SUBMITTED",
        summary: k % 2 ? "خلصنا محارة الدور الأول ونضفنا الموقع" : "خلصنا محارة الصالة والكهربا ماشية",
        problems: k === 2 ? "سلك الكهربا اتأخر" : null,
        tomorrowNeeds: "٢٠ شكارة أسمنت",
        workersCount: 6 + k,
        incompleteReason: k === 2 ? "مالحقتش عشان السلك ماوصلش" : null,
        submittedAt: new Date(`${d}T15:30:00Z`),
      },
    });
    await db.task.updateMany({
      where: { projectId: villa.id, assigneeId: shaimaa.id, workDate: asDbDate(d) },
      data: { dailyReportId: r.id },
    });
    const flags = await db.$transaction((tx) => computeFlags(tx, r.id));
    await db.dailyReport.update({ where: { id: r.id }, data: { flags } });
    reports.push(r.id);
  }
  if (reports[0])
    await reviewReport(manager, { reportId: reports[0], decision: "ACCEPT", clientNote: "خلصنا محارة الصالة بالكامل" });
  if (reports[1])
    await reviewReport(manager, {
      reportId: reports[1],
      decision: "REJECT",
      comment: "الصورة مش واضحة فيها المحارة؛ صوّر الحيطة كلها",
    });
  // reports[2] stays INCOMPLETE for tonight's review; the last day becomes MISSING
  if (days.length) await markMissing(new Date(`${addDays(days.at(-1)!, 1)}T00:30:00Z`));

  const published = await db.mediaAsset.findMany({
    where: { projectId: villa.id, kind: "PHOTO", taskId: { not: null } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 4,
  });
  if (published.length)
    await publishToClient(manager, {
      projectId: villa.id,
      mediaIds: published.map((x) => x.id),
      caption: "محارة الصالة خلصت",
    });
  return { seeded: true, days: days.length, photos: shot };
}
