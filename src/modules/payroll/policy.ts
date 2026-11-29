/**
 * The payroll policy (اللائحة): a closed set of typed rules (docs/modules/08-payroll.md "Policy"). No free-form
 * expressions. A saved policy is a new immutable PolicyVersion; a run uses one version.
 */
import { z } from "zod";

/** Days of salary, up to 3 dp ("0.25" = ¼ day). */
const zDays = z
  .string()
  .regex(/^\d{1,2}(\.\d{1,3})?$/, "DAYS_FORMAT")
  .refine((v) => Number(v) > 0 && Number(v) <= 31, "DAYS_RANGE");
const zMultiplier = z
  .string()
  .regex(/^\d{1,2}(\.\d{1,3})?$/, "MULTIPLIER_FORMAT")
  .refine((v) => Number(v) > 0 && Number(v) <= 10, "MULTIPLIER_RANGE");
const zAmount = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, "AMOUNT_FORMAT")
  .refine((v) => Number(v) > 0, "AMOUNT_POSITIVE");

/** A tier deducts `days` when the minutes are strictly more than `overMinutes` (the highest matching tier wins). */
export const tierSchema = z.object({ overMinutes: z.number().int().min(0).max(1440), days: zDays });
const tiers = z
  .array(tierSchema)
  .min(1)
  .max(6)
  .superRefine((ts, c) => {
    for (let k = 1; k < ts.length; k++) {
      if (ts[k]!.overMinutes <= ts[k - 1]!.overMinutes)
        c.addIssue({ code: "custom", path: [k, "overMinutes"], message: "TIERS_ORDER" });
      if (Number(ts[k]!.days) < Number(ts[k - 1]!.days))
        c.addIssue({ code: "custom", path: [k, "days"], message: "TIERS_DAYS_ORDER" });
    }
  });

export const ruleSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("LATE_TIER"),
    graceMinutes: z.number().int().min(0).max(120),
    tiers,
    /** The first N late days of the month in the first tier are not deducted. */
    freeLatesPerMonth: z.number().int().min(0).max(31),
  }),
  z.object({ kind: z.literal("EARLY_LEAVE"), graceMinutes: z.number().int().min(0).max(120), tiers }),
  z.object({ kind: z.literal("ABSENCE"), multiplier: zMultiplier }),
  z.object({
    kind: z.literal("MISSING_REPORT"),
    days: zDays,
    statuses: z
      .array(z.enum(["MISSING", "REJECTED"]))
      .min(1)
      .max(2),
  }),
  z.object({ kind: z.literal("MISSED_PING"), days: zDays }),
  z.object({ kind: z.literal("OVERTIME"), multiplier: zMultiplier, requiresApproval: z.boolean() }),
  z.object({
    kind: z.literal("FIXED_INCENTIVE"),
    label: z.string().trim().min(2).max(80),
    amount: zAmount,
    condition: z.enum(["NO_DEDUCTIONS", "NO_ABSENCE_NO_LATE"]),
  }),
]);
export type PolicyRule = z.infer<typeof ruleSchema>;

export const policyRulesSchema = z
  .array(ruleSchema)
  .max(20)
  .superRefine((rs, c) => {
    const seen = new Set<string>();
    rs.forEach((r, k) => {
      if (r.kind === "FIXED_INCENTIVE") return;
      if (seen.has(r.kind)) c.addIssue({ code: "custom", path: [k, "kind"], message: "RULE_DUPLICATE" });
      seen.add(r.kind);
    });
  });
export type PolicyRules = z.infer<typeof policyRulesSchema>;

export interface Policy {
  daysPerMonth: number;
  rules: PolicyRules;
}

/** Policy v1 from the spec's defaults (docs/modules/08-payroll.md table); incentives only when the owner sets one. */
export const DEFAULT_POLICY_RULES: PolicyRules = [
  {
    kind: "LATE_TIER",
    graceMinutes: 15,
    tiers: [
      { overMinutes: 15, days: "0.25" },
      { overMinutes: 30, days: "0.5" },
      { overMinutes: 60, days: "1" },
    ],
    freeLatesPerMonth: 0,
  },
  {
    kind: "EARLY_LEAVE",
    graceMinutes: 15,
    tiers: [
      { overMinutes: 15, days: "0.25" },
      { overMinutes: 30, days: "0.5" },
      { overMinutes: 60, days: "1" },
    ],
  },
  { kind: "ABSENCE", multiplier: "1" },
  { kind: "MISSING_REPORT", days: "0.25", statuses: ["MISSING", "REJECTED"] },
  { kind: "MISSED_PING", days: "0.25" },
  { kind: "OVERTIME", multiplier: "1.5", requiresApproval: true },
];

export const ruleOf = <K extends PolicyRule["kind"]>(rules: PolicyRules, kind: K) =>
  rules.find((r) => r.kind === kind) as Extract<PolicyRule, { kind: K }> | undefined;

/** The tier index and days for a number of minutes (−1 when within grace or below every tier). */
export function tierFor(minutes: number, grace: number, ts: { overMinutes: number; days: string }[]) {
  if (minutes <= grace) return { index: -1, days: null as string | null };
  let index = -1;
  ts.forEach((t, k) => {
    if (minutes > t.overMinutes) index = k;
  });
  return { index, days: index >= 0 ? ts[index]!.days : null };
}
