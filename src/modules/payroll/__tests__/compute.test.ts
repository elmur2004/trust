import { describe, expect, it } from "vitest";
import { computePayslip, daysBetween, hashInputs, salarySegments, type PayslipInputs } from "../compute";
import { DEFAULT_POLICY_RULES, policyRulesSchema, type Policy } from "../policy";

const policy: Policy = { daysPerMonth: 30, rules: DEFAULT_POLICY_RULES };

/** An October-2026 employee on 9,000/month (day rate 300), Friday weekend, 09:00–17:00. */
const base = (over: Partial<PayslipInputs> = {}): PayslipInputs => ({
  employee: { id: "e1", hasUser: true, hireDate: "2025-01-01", endDate: null },
  period: { from: "2026-10-01", to: "2026-10-31" },
  salaries: [{ effectiveFrom: "2025-01-01", base: "9000.00", allowances: "0.00" }],
  schedule: { startTime: "09:00", endTime: "17:00", weekendDays: [5] },
  holidays: [],
  days: [],
  exceptions: [],
  leaves: [],
  reports: [],
  overtime: [],
  manual: [],
  adjustments: [],
  ...over,
});
const lateOn = (date: string, minutes: number, id = `x-${date}`) => ({
  days: [{ id: `d-${date}`, workDate: date, lateMinutes: minutes, earlyLeaveMinutes: 0, overtimeMinutes: 0 }],
  exceptions: [{ id, workDate: date, kind: "LATE_ARRIVAL" as const, status: "CONFIRMED" as const }],
});
const ded = (r: ReturnType<typeof computePayslip>, kind: string) => r.lines.filter((l) => l.ruleKind === kind);

describe("payroll compute (pure)", () => {
  it("a full month is exactly the salary; allowances are a separate earning, never in the day rate", () => {
    for (const [from, to] of [
      ["2027-02-01", "2027-02-28"],
      ["2026-09-01", "2026-09-30"],
      ["2026-10-01", "2026-10-31"],
    ] as const) {
      const r = computePayslip(
        base({
          period: { from, to },
          salaries: [{ effectiveFrom: "2025-01-01", base: "7777.77", allowances: "500.00" }],
        }),
        policy,
      );
      expect(ded(r, "BASE")[0]).toMatchObject({ qty: "1.000", amount: "7777.77" });
      expect(ded(r, "ALLOWANCE")[0]?.amount).toBe("500.00");
      expect(r.net).toBe("8277.77");
    }
  });

  it("late tiers: 15 → 0, 16–30 → ¼, 31–60 → ½, over 60 → 1 day (boundaries in the lower tier)", () => {
    const cases: [number, string | null][] = [
      [15, null],
      [16, "0.250"],
      [30, "0.250"],
      [31, "0.500"],
      [60, "0.500"],
      [61, "1.000"],
    ];
    for (const [min, qty] of cases) {
      const r = computePayslip(base(lateOn("2026-10-05", min)), policy);
      const l = ded(r, "LATE_TIER");
      if (qty === null) expect(l).toEqual([]);
      else expect(l[0]).toMatchObject({ qty, rate: "300.0000", evidenceType: "AttendanceException" });
    }
  });

  it("only confirmed exceptions deduct; an open one is an anomaly", () => {
    const x = lateOn("2026-10-05", 40);
    const r = computePayslip(base({ ...x, exceptions: [{ ...x.exceptions[0]!, status: "OPEN" }] }), policy);
    expect(ded(r, "LATE_TIER")).toEqual([]);
    expect(r.anomalies).toContain("OPEN_EXCEPTIONS");
  });

  it("free lates: with 2 free lates the 3rd first-tier late is deducted; second-tier lates are never free", () => {
    const rules = policyRulesSchema.parse(
      DEFAULT_POLICY_RULES.map((r) => (r.kind === "LATE_TIER" ? { ...r, freeLatesPerMonth: 2 } : r)),
    );
    const dates = ["2026-10-04", "2026-10-05", "2026-10-06"];
    const r = computePayslip(
      base({
        days: [
          ...dates.map((d) => ({
            id: `d-${d}`,
            workDate: d,
            lateMinutes: 20,
            earlyLeaveMinutes: 0,
            overtimeMinutes: 0,
          })),
          { id: "d-7", workDate: "2026-10-07", lateMinutes: 45, earlyLeaveMinutes: 0, overtimeMinutes: 0 },
        ],
        exceptions: [...dates, "2026-10-07"].map((d) => ({
          id: `x-${d}`,
          workDate: d,
          kind: "LATE_ARRIVAL" as const,
          status: "CONFIRMED" as const,
        })),
      }),
      { daysPerMonth: 30, rules },
    );
    expect(ded(r, "LATE_TIER").map((l) => [l.evidenceId, l.qty])).toEqual([
      ["x-2026-10-06", "0.250"],
      ["x-2026-10-07", "0.500"],
    ]);
  });

  it("early leave uses the same tiers; absence is one day; unpaid leave deducts each working day, paid leave nothing", () => {
    const r = computePayslip(
      base({
        days: [{ id: "d1", workDate: "2026-10-08", lateMinutes: 0, earlyLeaveMinutes: 35, overtimeMinutes: 0 }],
        exceptions: [
          { id: "ee", workDate: "2026-10-08", kind: "EARLY_LEAVE", status: "CONFIRMED" },
          { id: "ab", workDate: "2026-10-11", kind: "ABSENCE", status: "CONFIRMED" },
          { id: "ab2", workDate: "2026-10-20", kind: "ABSENCE", status: "CONFIRMED" }, // inside the unpaid leave
        ],
        leaves: [
          { id: "lv", from: "2026-10-20", to: "2026-10-24", type: "UNPAID" }, // Tue–Sat, Friday 23rd is the weekend
          { id: "sk", from: "2026-10-26", to: "2026-10-27", type: "SICK" },
        ],
      }),
      policy,
    );
    expect(ded(r, "EARLY_LEAVE")[0]).toMatchObject({ qty: "0.500", amount: "150.00" });
    expect(ded(r, "ABSENCE").map((l) => l.evidenceId)).toEqual(["ab"]);
    expect(ded(r, "UNPAID_LEAVE").map((l) => l.lineKey)).toEqual([
      "UNPAID_LEAVE:lv:2026-10-20",
      "UNPAID_LEAVE:lv:2026-10-21",
      "UNPAID_LEAVE:lv:2026-10-22",
      "UNPAID_LEAVE:lv:2026-10-24",
    ]);
    expect(r.deductions).toBe("1650.00"); // 150 + 300 + 4 × 300
  });

  it("reports: MISSING and REJECTED deduct ¼ once per day; unreviewed ones are an anomaly; pings only when confirmed", () => {
    const r = computePayslip(
      base({
        reports: [
          { id: "r1", workDate: "2026-10-05", status: "MISSING" },
          { id: "r2", workDate: "2026-10-05", status: "REJECTED" }, // a second site the same day
          { id: "r3", workDate: "2026-10-06", status: "REJECTED" },
          { id: "r4", workDate: "2026-10-07", status: "SUBMITTED" },
        ],
        exceptions: [
          { id: "p1", workDate: "2026-10-05", kind: "PING_MISSED", status: "CONFIRMED" },
          { id: "p2", workDate: "2026-10-06", kind: "PING_MISSED", status: "OPEN" },
        ],
      }),
      policy,
    );
    expect(ded(r, "MISSING_REPORT").map((l) => [l.evidenceId, l.amount])).toEqual([
      ["r1", "75.00"],
      ["r3", "75.00"],
    ]);
    expect(ded(r, "MISSED_PING").map((l) => l.evidenceId)).toEqual(["p1"]);
    expect(r.anomalies).toEqual(["OPEN_EXCEPTIONS", "UNREVIEWED_REPORTS"]);
  });

  it("overtime: approved minutes × 1.5 hourly (day rate ÷ 8 h); measured minutes only when no approval is required", () => {
    const days = [{ id: "d1", workDate: "2026-10-05", lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 90 }];
    const r = computePayslip(base({ days, overtime: [{ id: "o1", workDate: "2026-10-05", minutes: 120 }] }), policy);
    expect(ded(r, "OVERTIME")[0]).toMatchObject({ qty: "2.000", rate: "56.2500", amount: "112.50" });
    const auto = policyRulesSchema.parse(
      DEFAULT_POLICY_RULES.map((x) => (x.kind === "OVERTIME" ? { ...x, requiresApproval: false } : x)),
    );
    const r2 = computePayslip(base({ days }), { daysPerMonth: 30, rules: auto });
    expect(ded(r2, "OVERTIME")[0]).toMatchObject({ qty: "1.500", evidenceType: "AttendanceDay" });
  });

  it("incentive: paid only for a whole clean month", () => {
    const rules = policyRulesSchema.parse([
      ...DEFAULT_POLICY_RULES,
      { kind: "FIXED_INCENTIVE", label: "حافز انتظام", amount: "500", condition: "NO_DEDUCTIONS" },
    ]);
    const p: Policy = { daysPerMonth: 30, rules };
    expect(ded(computePayslip(base(), p), "FIXED_INCENTIVE")[0]?.amount).toBe("500.00");
    expect(ded(computePayslip(base(lateOn("2026-10-05", 40)), p), "FIXED_INCENTIVE")).toEqual([]);
    const hired = base({ employee: { id: "e1", hasUser: true, hireDate: "2026-10-15", endDate: null } });
    expect(ded(computePayslip(hired, p), "FIXED_INCENTIVE")).toEqual([]);
  });

  it("proration: a hire on the 15th earns 17 of 31 days; a raise mid-month splits the period", () => {
    const hired = computePayslip(
      base({ employee: { id: "e1", hasUser: true, hireDate: "2026-10-15", endDate: null } }),
      policy,
    );
    expect(ded(hired, "BASE")[0]).toMatchObject({ qty: "17.000", rate: "290.3226", amount: "4935.48" });
    const raise = base({
      salaries: [
        { effectiveFrom: "2025-01-01", base: "9000.00", allowances: "0.00" },
        { effectiveFrom: "2026-10-16", base: "12000.00", allowances: "0.00" },
      ],
      ...lateOn("2026-10-20", 40),
    });
    expect(salarySegments(raise).map((s) => [s.from, s.to, s.base])).toEqual([
      ["2026-10-01", "2026-10-15", "9000.00"],
      ["2026-10-16", "2026-10-31", "12000.00"],
    ]);
    const r = computePayslip(raise, policy);
    expect(ded(r, "BASE").map((l) => l.amount)).toEqual(["4354.84", "6193.55"]);
    expect(ded(r, "LATE_TIER")[0]?.rate).toBe("400.0000"); // the day rate in force on the evidence day
  });

  it("DST weeks: calendar day counts never shift (Cairo spring and autumn changes)", () => {
    expect(daysBetween("2027-04-01", "2027-04-30")).toBe(30);
    expect(daysBetween("2027-10-01", "2027-10-31")).toBe(31);
    const r = computePayslip(
      base({ period: { from: "2027-10-01", to: "2027-10-31" }, ...lateOn("2027-10-29", 31) }),
      policy,
    );
    expect(ded(r, "BASE")[0]?.qty).toBe("1.000");
    expect(ded(r, "LATE_TIER")[0]?.qty).toBe("0.500");
  });

  it("manual lines and carried adjustments; a negative net is an anomaly", () => {
    const r = computePayslip(
      base({
        manual: [
          {
            lineKey: "MANUAL:m1",
            kind: "EARNING",
            ruleKind: "MANUAL",
            label: "مكافأة",
            amount: "250.00",
            note: "شغل زيادة",
          },
          {
            lineKey: "CUSTODY:e1",
            kind: "DEDUCTION",
            ruleKind: "CUSTODY",
            label: "خصم عهدة",
            amount: "9500.00",
            note: "رد عهدة",
          },
        ],
        adjustments: [{ id: "a1", amount: "-100.00", reason: "فرق شهر سبتمبر" }],
      }),
      policy,
    );
    expect(r.earnings).toBe("9250.00");
    expect(r.deductions).toBe("9600.00");
    expect(r.net).toBe("-350.00");
    expect(r.anomalies).toContain("NEGATIVE_NET");
    expect(r.lines.find((l) => l.ruleKind === "MANUAL")).toMatchObject({ isManual: true, note: "شغل زيادة" });
  });

  it("disciplinary deductions over 5 days are flagged (no automatic cap)", () => {
    const dates = Array.from({ length: 6 }, (_, k) => `2026-10-${String(4 + k).padStart(2, "0")}`);
    const r = computePayslip(
      base({
        days: dates.map((d) => ({
          id: `d-${d}`,
          workDate: d,
          lateMinutes: 90,
          earlyLeaveMinutes: 0,
          overtimeMinutes: 0,
        })),
        exceptions: dates.map((d) => ({
          id: `x-${d}`,
          workDate: d,
          kind: "LATE_ARRIVAL" as const,
          status: "CONFIRMED" as const,
        })),
      }),
      policy,
    );
    expect(ded(r, "LATE_TIER")).toHaveLength(6);
    expect(r.anomalies).toContain("DISCIPLINARY_OVER_5_DAYS");
  });

  it("determinism: the hash ignores list order; the same inputs give the same lines; a change changes the hash", () => {
    const a = base({
      ...lateOn("2026-10-05", 40),
      reports: [
        { id: "r1", workDate: "2026-10-05", status: "MISSING" },
        { id: "r3", workDate: "2026-10-06", status: "REJECTED" },
      ],
    });
    const b = { ...a, reports: [...a.reports].reverse() };
    expect(hashInputs(a, policy)).toBe(hashInputs(b, policy));
    expect(computePayslip(a, policy)).toEqual(computePayslip(b, policy));
    expect(hashInputs({ ...a, reports: a.reports.slice(1) }, policy)).not.toBe(hashInputs(a, policy));
    expect(hashInputs(a, { daysPerMonth: 26, rules: DEFAULT_POLICY_RULES })).not.toBe(hashInputs(a, policy));
  });

  it("policy: unknown kinds, unordered tiers and duplicate rules are refused", () => {
    expect(policyRulesSchema.safeParse([{ kind: "BONUS_X" }]).success).toBe(false);
    const bad = DEFAULT_POLICY_RULES.map((r) =>
      r.kind === "LATE_TIER"
        ? {
            ...r,
            tiers: [
              { overMinutes: 30, days: "0.5" },
              { overMinutes: 15, days: "0.25" },
            ],
          }
        : r,
    );
    expect(policyRulesSchema.safeParse(bad).success).toBe(false);
    expect(policyRulesSchema.safeParse([...DEFAULT_POLICY_RULES, DEFAULT_POLICY_RULES[2]]).success).toBe(false);
    expect(policyRulesSchema.safeParse(DEFAULT_POLICY_RULES).success).toBe(true);
  });

  it("review fixes: overlapping unpaid leaves deduct once a day; no absence on a leave day; allowance-only change keeps the base exact", () => {
    const r = computePayslip(
      base({
        leaves: [
          { id: "l1", from: "2026-10-20", to: "2026-10-21", type: "UNPAID" },
          { id: "l2", from: "2026-10-21", to: "2026-10-22", type: "UNPAID" },
          { id: "an", from: "2026-10-26", to: "2026-10-26", type: "ANNUAL" },
        ],
        exceptions: [{ id: "ab", workDate: "2026-10-26", kind: "ABSENCE", status: "CONFIRMED" }],
      }),
      policy,
    );
    expect(ded(r, "UNPAID_LEAVE").map((l) => l.lineKey)).toEqual([
      "UNPAID_LEAVE:l1:2026-10-20",
      "UNPAID_LEAVE:l1:2026-10-21",
      "UNPAID_LEAVE:l2:2026-10-22",
    ]);
    expect(ded(r, "ABSENCE")).toEqual([]);
    expect(r.anomalies).toContain("LEAVE_AND_ABSENCE");
    const split = computePayslip(
      base({
        salaries: [
          { effectiveFrom: "2025-01-01", base: "7000.00", allowances: "0.00" },
          { effectiveFrom: "2026-10-11", base: "7000.00", allowances: "300.00" },
        ],
      }),
      policy,
    );
    expect(ded(split, "BASE").map((l) => l.amount)).toEqual(["7000.00"]);
    expect(split.anomalies).toContain("SALARY_CHANGE");
  });

  it("review fixes: no account, a new hire and the compute version are visible", () => {
    const r = computePayslip(
      base({ employee: { id: "e9", hasUser: false, hireDate: "2026-10-15", endDate: null } }),
      policy,
    );
    expect(r.anomalies).toEqual(expect.arrayContaining(["NO_ACCOUNT", "NEW_HIRE", "NO_ATTENDANCE_SOURCE"]));
    expect(r.hasExceptions).toBe(true);
    // the overtime rate is rounded once: 7000 ÷ 30 ÷ 480 × 60 × 1.5 = 43.75
    const ot = computePayslip(
      base({
        salaries: [{ effectiveFrom: "2025-01-01", base: "7000.00", allowances: "0.00" }],
        overtime: [{ id: "o1", workDate: "2026-10-05", minutes: 60 }],
      }),
      policy,
    );
    expect(ded(ot, "OVERTIME")[0]).toMatchObject({ rate: "43.7500", amount: "43.75" });
  });

  it("a confirmed absence is not deducted on a holiday, a weekend, or a day the employee turned out to be present", () => {
    const absent = (workDate: string) => ({
      id: `ab-${workDate}`,
      workDate,
      kind: "ABSENCE" as const,
      status: "CONFIRMED" as const,
    });
    // the holiday was entered after the day had been closed as absent (Eid is known late)
    const holiday = computePayslip(base({ holidays: ["2026-10-06"], exceptions: [absent("2026-10-06")] }), policy);
    expect(ded(holiday, "ABSENCE")).toEqual([]);
    expect(holiday.anomalies).toContain("ABSENCE_NOT_A_WORK_DAY");
    expect(holiday.net).toBe("9000.00");
    // 2026-10-09 is a Friday
    const friday = computePayslip(base({ exceptions: [absent("2026-10-09")] }), policy);
    expect(ded(friday, "ABSENCE")).toEqual([]);
    expect(friday.anomalies).toContain("ABSENCE_NOT_A_WORK_DAY");
    // the punches arrived with a later fingerprint export
    const present = computePayslip(
      base({
        days: [
          { id: "d1", workDate: "2026-10-05", lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, present: true },
        ],
        exceptions: [absent("2026-10-05")],
      }),
      policy,
    );
    expect(ded(present, "ABSENCE")).toEqual([]);
    expect(present.anomalies).toContain("ABSENCE_BUT_PRESENT");
    expect(present.net).toBe("9000.00");
    // an ordinary working day with nobody there is still a day's pay
    const real = computePayslip(
      base({
        days: [
          {
            id: "d1",
            workDate: "2026-10-05",
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            overtimeMinutes: 0,
            present: false,
          },
        ],
        exceptions: [absent("2026-10-05")],
      }),
      policy,
    );
    expect(ded(real, "ABSENCE")[0]).toMatchObject({ amount: "300.00" });
    expect(real.anomalies).not.toContain("ABSENCE_BUT_PRESENT");
  });
});
