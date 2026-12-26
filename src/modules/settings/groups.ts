/**
 * The settings editor's groups (docs/modules/11 "Settings"): each key has a field type and bounds. The page renders
 * a form from this; `updateSettings` validates every key with the same bounds and writes them in one transaction.
 * Money keys (finance., payroll., …) need `settings.money` (permissions.settingActionFor).
 */
import type { SettingKey } from "./service";

export type FieldType =
  | { kind: "text"; max: number }
  | { kind: "textarea"; max: number }
  | { kind: "int"; min: number; max: number }
  | { kind: "decimal"; min: number; max: number }
  | { kind: "bool" }
  | { kind: "time" }
  | { kind: "lines"; max: number }
  | { kind: "select"; options: readonly string[]; labels: string }
  | { kind: "range"; min: number; max: number }
  | { kind: "window" }
  | { kind: "terms" }
  | { kind: "notifyDefaults" };

export interface SettingField {
  key: SettingKey;
  type: FieldType;
}

export const SETTING_GROUPS = {
  company: [
    { key: "company.name", type: { kind: "text", max: 120 } },
    { key: "company.address", type: { kind: "text", max: 200 } },
    { key: "company.phone", type: { kind: "text", max: 30 } },
    { key: "company.taxNo", type: { kind: "text", max: 40 } },
  ],
  estimates: [
    { key: "estimate.defaultSupervisionPct", type: { kind: "decimal", min: 0, max: 100 } },
    { key: "estimate.validityDays", type: { kind: "int", min: 1, max: 365 } },
    { key: "estimate.defaultPaymentTerms", type: { kind: "terms" } },
    { key: "estimate.defaultTerms", type: { kind: "textarea", max: 4000 } },
    { key: "estimate.pdfFooterNote", type: { kind: "textarea", max: 500 } },
    { key: "estimate.materialsNote", type: { kind: "textarea", max: 300 } },
    { key: "quotation.validityDays", type: { kind: "int", min: 1, max: 180 } },
    { key: "quotation.defaultTerms", type: { kind: "textarea", max: 2000 } },
    {
      key: "estimate.defaultPdfVariant",
      type: {
        kind: "select",
        options: ["client-summary", "client-detailed", "internal-costing", "materials-list"],
        labels: "estimates.pdf.variants",
      },
    },
    { key: "crm.requirePaidEstimateQuotation", type: { kind: "bool" } },
  ],
  attendance: [
    { key: "attendance.radiusDefaultM", type: { kind: "int", min: 20, max: 1000 } },
    { key: "attendance.maxAccuracyM", type: { kind: "int", min: 10, max: 500 } },
    { key: "attendance.pingsPerDay", type: { kind: "range", min: 0, max: 10 } },
    { key: "attendance.morningWindow", type: { kind: "window" } },
    { key: "attendance.sampleCount", type: { kind: "int", min: 1, max: 10 } },
    { key: "attendance.nonceTtlSec", type: { kind: "int", min: 30, max: 600 } },
    { key: "attendance.flagForeignIp", type: { kind: "bool" } },
    { key: "attendance.rejectedAttemptsForException", type: { kind: "int", min: 1, max: 20 } },
    { key: "attendance.challengesPerMinute", type: { kind: "int", min: 1, max: 60 } },
    { key: "attendance.duplicatePhotoHamming", type: { kind: "int", min: 0, max: 20 } },
    { key: "attendance.duplicatePhotoDays", type: { kind: "int", min: 1, max: 365 } },
    { key: "attendance.pingOkMin", type: { kind: "int", min: 1, max: 60 } },
    { key: "attendance.pingLateMin", type: { kind: "int", min: 1, max: 120 } },
    { key: "attendance.autoCloseAt", type: { kind: "time" } },
    { key: "attendance.checkoutRequiresReport", type: { kind: "bool" } },
    { key: "attendance.travelCountsAsWork", type: { kind: "bool" } },
    { key: "attendance.travelCapMin", type: { kind: "int", min: 0, max: 480 } },
    { key: "custody.requireReceiptPhoto", type: { kind: "bool" } },
    { key: "custody.categories", type: { kind: "lines", max: 30 } },
  ],
  finance: [
    { key: "finance.invoice.dueDays", type: { kind: "int", min: 0, max: 120 } },
    { key: "finance.lock.overdueDays", type: { kind: "int", min: 0, max: 120 } },
    { key: "finance.lock.negativeTolerance", type: { kind: "decimal", min: 0, max: 10_000_000 } },
    { key: "finance.lock.dismissSnoozeDays", type: { kind: "int", min: 1, max: 60 } },
    { key: "finance.lock.overrideMaxDays", type: { kind: "int", min: 1, max: 90 } },
    { key: "finance.portal.paymentInstructions", type: { kind: "textarea", max: 1000 } },
    { key: "payroll.payoutDay", type: { kind: "int", min: 1, max: 28 } },
    { key: "payroll.disputeWindowHours", type: { kind: "int", min: 1, max: 168 } },
  ],
  stores: [
    { key: "inventory.requireReceiptPhoto", type: { kind: "bool" } },
    { key: "inventory.requireSignature", type: { kind: "bool" } },
  ],
  media: [
    { key: "media.selfieRetentionMonths", type: { kind: "int", min: 1, max: 60 } },
    { key: "media.zipMaxFiles", type: { kind: "int", min: 10, max: 1000 } },
    { key: "reports.lateSubmitDays", type: { kind: "int", min: 0, max: 7 } },
    { key: "reports.overQtyFactor", type: { kind: "decimal", min: 1, max: 10 } },
    { key: "chat.editWindowMinutes", type: { kind: "int", min: 0, max: 1440 } },
  ],
  notifications: [{ key: "notifications.defaults", type: { kind: "notifyDefaults" } }],
} as const satisfies Record<string, readonly SettingField[]>;

export type SettingGroup = keyof typeof SETTING_GROUPS;
export const SETTING_GROUP_KEYS = Object.keys(SETTING_GROUPS) as SettingGroup[];
