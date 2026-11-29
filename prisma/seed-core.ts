/**
 * Reference data every database needs, demo or production (prisma/seed.ts and scripts/ops/bootstrap.ts):
 * units, regions, default settings, work schedules, fixed-date public holidays. Idempotent (upserts, never updates).
 */
import type { PrismaClient } from "../src/generated/prisma/client";

export async function seedCore(db: PrismaClient) {
  const units = [
    ["m2", "م²", "m²"],
    ["lm", "م.ط", "lm"],
    ["m3", "م³", "m³"],
    ["pcs", "عدد", "pcs"],
    ["kg", "كجم", "kg"],
    ["ton", "طن", "ton"],
    ["bag", "شيكارة", "bag"],
    ["thousand", "ألف", "1000 pcs"],
    ["lumpsum", "مقطوعية", "lump sum"],
  ] as const;
  for (const [code, nameAr, nameEn] of units)
    await db.unit.upsert({ where: { code }, update: {}, create: { code, nameAr, nameEn } });

  for (const nameAr of ["الشروق", "القاهرة الجديدة", "الزقازيق", "العاشر من رمضان", "مدينة نصر"]) {
    await db.region.upsert({ where: { nameAr }, update: {}, create: { nameAr } });
  }

  const settings: Record<string, unknown> = {
    "estimate.defaultSupervisionPct": "15",
    "estimate.validityDays": 14,
    "attendance.radiusDefaultM": 100,
    "attendance.maxAccuracyM": 100,
    "attendance.nonceTtlSec": 90,
    "attendance.sampleCount": 5,
    "attendance.pingsPerDay": { min: 2, max: 4 },
    "attendance.pingOkMin": 10,
    "attendance.pingLateMin": 30,
    "attendance.morningWindow": { from: "07:00", to: "07:30" },
    "attendance.requirePasskey": false,
    "attendance.autoCloseAt": "23:59",
    "payroll.daysPerMonth": 30,
    "payroll.payoutDay": 2,
    "payroll.disputeWindowHours": 48,
    "finance.lock.overdueDays": 3,
    "finance.lock.negativeTolerance": "0",
  };
  for (const [key, value] of Object.entries(settings)) {
    await db.setting.upsert({ where: { key }, update: {}, create: { key, value: value as never } });
  }

  // Working hours and weekend are an open owner question (docs/STATUS.md); Friday-only weekend until answered.
  for (const s of [
    { name: "دوام المواقع", startTime: "08:00", endTime: "16:00" },
    { name: "دوام المكتب", startTime: "09:00", endTime: "17:00" },
  ]) {
    const existing = await db.workSchedule.findFirst({ where: { name: s.name } });
    if (!existing) await db.workSchedule.create({ data: { ...s, graceMinutes: 15, weekendDays: [5] } });
  }

  // Fixed-date Egyptian public holidays (Islamic holidays move every year; the office adds them in settings).
  const holidays: [string, string][] = [
    ["2027-01-07", "عيد الميلاد المجيد"],
    ["2027-01-25", "عيد الشرطة وثورة 25 يناير"],
    ["2027-04-25", "عيد تحرير سيناء"],
    ["2027-05-01", "عيد العمال"],
    ["2027-06-30", "ذكرى ثورة 30 يونيو"],
    ["2027-07-23", "عيد ثورة 23 يوليو"],
    ["2027-10-06", "عيد القوات المسلحة"],
  ];
  if (!(await db.holiday.count())) for (const [d, name] of holidays) {
    const date = new Date(`${d}T00:00:00Z`);
    await db.holiday.upsert({ where: { date }, update: {}, create: { date, name } });
  }
}
