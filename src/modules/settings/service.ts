/**
 * Typed settings with defaults (the `Setting` table stores JSON per key). Reads fall back to the default, so tests
 * and fresh databases work without a seed. The settings editor (phase 9) writes through `setSetting`.
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { assertCan, can, settingActionFor, type Ctx } from "@/lib/auth/permissions";
import type { db as Db, Tx } from "@/lib/db";
import { Forbidden, Validation } from "@/lib/errors";
import { z } from "zod";
import { SETTING_GROUPS, type FieldType, type SettingGroup } from "./groups";

export const SETTING_DEFAULTS = {
  "company.name": "TRUST للمقاولات والتصميم الداخلي",
  "company.address": "القاهرة — مصر",
  "company.phone": "",
  "company.taxNo": "",
  "estimate.defaultSupervisionPct": "15",
  "estimate.validityDays": 90, // "سارية لمدة 3 شهور من تاريخ تحرير المقايسة" (the company's current estimates)
  "estimate.defaultPaymentTerms": [
    { label: "دفعة مقدمة عند التعاقد", percent: "30" },
    { label: "بعد أعمال التأسيس", percent: "30" },
    { label: "بعد أعمال التشطيب", percent: "30" },
    { label: "عند التسليم", percent: "10" },
  ] as { label: string; percent: string }[],
  "estimate.defaultTerms":
    "جميع الأسعار بالجنيه المصري.\nالأسعار غير شاملة ضريبة القيمة المضافة.\nالأسعار المذكورة في عرض السعر سارية لمدة 3 شهور من تاريخ تحرير المقايسة ما لم يحدث تغيير في الأسعار.",
  /** The highlighted line under the terms of every client estimate (the company's current estimate files). */
  "estimate.pdfFooterNote":
    "شركة TRUST For Construction & Decoration هي صاحبة الحق في تمديد صلاحية العرض أو تعديل الأسعار",
  /** Quick-insert text for a line's client note (the most common one in the company's estimates). */
  "estimate.materialsNote": "السعر يختلف بناءً على تعديل اختيار الخامات من قبل العميل أو المهندس المسئول",
  "quotation.validityDays": 14,
  "quotation.defaultTerms": "عرض السعر ساري حتى تاريخ الصلاحية. يبدأ العمل بعد سداد قيمة الخدمة.",
  "attendance.radiusDefaultM": 100,
  "attendance.maxAccuracyM": 100,
  "attendance.nonceTtlSec": 90,
  "attendance.sampleCount": 5,
  "attendance.pingsPerDay": { min: 2, max: 4 },
  "attendance.pingOkMin": 10,
  "attendance.pingLateMin": 30,
  "attendance.graceLateMin": 15,
  "attendance.morningWindow": { from: "07:00", to: "07:30" },
  "attendance.requirePasskey": false,
  "attendance.autoCloseAt": "23:59",
  "attendance.travelCountsAsWork": true,
  "attendance.travelCapMin": 120,
  "attendance.duplicatePhotoHamming": 6,
  "attendance.duplicatePhotoDays": 30,
  "attendance.rejectedAttemptsForException": 3,
  "attendance.checkoutRequiresReport": true, // phase 6: the daily report is written at check-out (site engineers)
  "attendance.challengesPerMinute": 10,
  "payroll.daysPerMonth": 30,
  "payroll.payoutDay": 2,
  "payroll.disputeWindowHours": 48,
  "finance.lock.overdueDays": 3,
  "finance.invoice.dueDays": 7,
  "crm.requirePaidEstimateQuotation": false,
  "finance.lock.negativeTolerance": "0",
  "media.selfieRetentionMonths": 12,
  "media.zipMaxFiles": 200, // phase 6 Q14: larger selections are split by the user
  "reports.lateSubmitDays": 2, // phase 6 Q9: a MISSING report can still be written this many days later
  "reports.overQtyFactor": "1.2", // phase 6 Q7: doneQty above expected × this flags the report
  "custody.requireReceiptPhoto": true, // phase 7 Q3: a spend needs its invoice photo (or a written reason)
  "custody.categories": ["نقل", "مواد صغيرة", "عدد وأدوات", "إكراميات", "أكل وشرب", "أخرى"], // phase 7 Q4
  "finance.lock.dismissSnoozeDays": 7, // phase 7 Q8: a dismissed suggestion stays quiet this long
  "finance.lock.overrideMaxDays": 30, // phase 7 Q11: the hidden "open until" override
  "finance.portal.paymentInstructions": "", // phase 7 Q12: shown on the locked portal card (bank / InstaPay details)
  "chat.editWindowMinutes": 15, // phase 7 Q15
} as const satisfies Record<string, unknown>;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
type Widen<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean : T;
export type SettingValue<K extends SettingKey> = Widen<(typeof SETTING_DEFAULTS)[K]>;

export async function getSetting<K extends SettingKey>(client: Tx | typeof Db, key: K): Promise<SettingValue<K>> {
  const row = await client.setting.findUnique({ where: { key }, select: { value: true } });
  return (row?.value ?? SETTING_DEFAULTS[key]) as SettingValue<K>;
}

export async function getSettings<K extends SettingKey>(client: Tx | typeof Db, keys: K[]) {
  const rows = await client.setting.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(keys.map((k) => [k, m.get(k) ?? SETTING_DEFAULTS[k]])) as { [P in K]: SettingValue<P> };
}

export async function setSetting<K extends SettingKey>(tx: Tx, ctx: Ctx, key: K, value: SettingValue<K>) {
  assertCan(ctx, settingActionFor(key));
  const before = await tx.setting.findUnique({ where: { key } });
  await tx.setting.upsert({
    where: { key },
    update: { value: value as Prisma.InputJsonValue, updatedById: ctx.userId },
    create: { key, value: value as Prisma.InputJsonValue, updatedById: ctx.userId },
  });
  await audit(tx, {
    actorId: ctx.userId,
    action: "settings.change",
    entityType: "Setting",
    entityId: key,
    before: before?.value,
    after: value,
  });
}

// ───────── the settings editor (phase 9) ─────────

const fieldSchema = (t: FieldType): z.ZodType => {
  switch (t.kind) {
    case "text":
      return z.string().trim().max(t.max);
    case "textarea":
      return z.string().trim().max(t.max);
    case "int":
      return z.number().int().min(t.min).max(t.max);
    case "decimal":
      return z
        .string()
        .regex(/^\d+(\.\d{1,3})?$/, "DECIMAL_FORMAT")
        .refine((v) => Number(v) >= t.min && Number(v) <= t.max, "OUT_OF_RANGE");
    case "bool":
      return z.boolean();
    case "time":
      return z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "TIME_FORMAT");
    case "lines":
      return z.array(z.string().trim().min(1).max(60)).min(1).max(t.max);
  }
};

/** Reads one group's current values (defaults where nothing is stored). */
export async function settingsGroup(client: Tx | typeof Db, ctx: Ctx, group: SettingGroup) {
  const fields = SETTING_GROUPS[group];
  const values = await getSettings(
    client,
    fields.map((f) => f.key),
  );
  return fields.map((f) => ({
    key: f.key,
    type: f.type,
    value: values[f.key],
    editable: canSet(ctx, f.key),
    money: settingActionFor(f.key) === "settings.money", // explains a read-only field ("owner and accountant only")
  }));
}

const canSet = (ctx: Ctx, key: string) => {
  try {
    assertCan(ctx, settingActionFor(key));
    return true;
  } catch {
    return false;
  }
};

/** Saves the keys of one group the user may change (each validated with the group's bounds), audited per key. */
export async function updateSettings(db: typeof Db, ctx: Ctx, group: SettingGroup, raw: unknown) {
  if (!can(ctx, "settings.manage") && !can(ctx, "settings.money")) throw Forbidden();
  const fields = SETTING_GROUPS[group];
  if (!fields) throw Validation("مجموعة إعدادات مش معروفة", [{ message: "VALIDATION" }]);
  const shape = Object.fromEntries(fields.map((f) => [f.key, fieldSchema(f.type).optional()]));
  const input = z.object(shape).strict().parse(raw) as Record<string, unknown>;
  const keys = Object.keys(input).filter((k) => input[k] !== undefined);
  if (!keys.length) return { saved: 0 };
  for (const k of keys) assertCan(ctx, settingActionFor(k));
  await db.$transaction(async (tx) => {
    for (const k of keys) await setSetting(tx, ctx, k as SettingKey, input[k] as never);
  });
  return { saved: keys.length };
}
