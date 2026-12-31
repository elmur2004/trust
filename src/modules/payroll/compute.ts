/**
 * Payroll compute — a pure function (no DB, no clock): `computePayslip(inputs, policy)` → lines with evidence,
 * anomalies and totals. Same inputs → same output; `hashInputs` is the stable sha256 of the inputs + policy.
 * Money only through src/lib/money.ts (rate 4 dp, qty 3 dp, each line rounded to 2 dp, totals = Σ lines).
 * Dates are Cairo calendar dates ("yyyy-mm-dd"); day counts never use milliseconds.
 */
import { createHash } from "node:crypto";
import {
  D,
  dayRate,
  lineAmount,
  overtimeRate,
  payslipTotals,
  prorateLine,
  round2,
  round3,
  sum,
  type DecimalLike,
} from "@/lib/money";
import { ruleOf, tierFor, type Policy } from "./policy";

export type LineKind = "EARNING" | "DEDUCTION";
export type RuleKind =
  | "BASE"
  | "ALLOWANCE"
  | "LATE_TIER"
  | "EARLY_LEAVE"
  | "ABSENCE"
  | "UNPAID_LEAVE"
  | "MISSING_REPORT"
  | "MISSED_PING"
  | "OVERTIME"
  | "FIXED_INCENTIVE"
  | "MANUAL"
  | "CUSTODY"
  | "ADJUSTMENT";

export interface PayslipInputs {
  employee: {
    id: string;
    hasUser: boolean;
    hireDate: string;
    endDate: string | null;
    /** Not used by the rules; hashed so a payment-detail change after the compute is visible. */
    payment?: { method: string; bankName: string | null; bankAccountNo: string | null };
  };
  period: { from: string; to: string };
  /** Salary rows in force during the period, each from its effectiveFrom (the one before the period start too). */
  salaries: { effectiveFrom: string; base: string; allowances: string }[];
  schedule: { startTime: string; endTime: string; weekendDays: number[] } | null;
  holidays: string[];
  days: {
    id: string;
    workDate: string;
    lateMinutes: number;
    earlyLeaveMinutes: number;
    overtimeMinutes: number;
    /** The day as it stands now shows the employee at work (sessions or punches), whatever an older exception says. */
    present?: boolean;
  }[];
  exceptions: {
    id: string;
    workDate: string;
    kind: "LATE_ARRIVAL" | "EARLY_LEAVE" | "ABSENCE" | "PING_MISSED";
    status: "OPEN" | "CONFIRMED";
  }[];
  leaves: { id: string; from: string; to: string; type: "ANNUAL" | "SICK" | "MISSION" | "UNPAID" }[];
  reports: { id: string; workDate: string; status: "MISSING" | "REJECTED" | "SUBMITTED" | "INCOMPLETE" }[];
  /** `measured`: what the day shows now, set only when it is less than the approved `minutes`. */
  overtime: {
    id: string;
    workDate: string;
    minutes: number;
    measured?: number;
    /** The schedule it was recorded under, set only when it is not the employee's present one. */
    schedule?: { startTime: string; endTime: string } | null;
  }[];
  manual: {
    lineKey: string;
    kind: LineKind;
    ruleKind: "MANUAL" | "CUSTODY";
    label: string;
    amount: string;
    note: string;
  }[];
  adjustments: { id: string; amount: string; reason: string }[];
}

export interface ComputedLine {
  lineKey: string;
  kind: LineKind;
  ruleKind: RuleKind;
  label: string;
  qty: string;
  rate: string;
  amount: string;
  evidenceType: string | null;
  evidenceId: string | null;
  isManual: boolean;
  note: string | null;
}

export type Anomaly =
  | "NEGATIVE_NET"
  | "OPEN_EXCEPTIONS"
  | "UNREVIEWED_REPORTS"
  | "NO_ATTENDANCE_SOURCE"
  | "DISCIPLINARY_OVER_5_DAYS"
  | "NO_SALARY"
  | "NO_ACCOUNT"
  | "NEW_HIRE"
  | "SALARY_CHANGE"
  | "LEAVE_AND_ABSENCE"
  | "ABSENCE_NOT_A_WORK_DAY"
  | "ABSENCE_BUT_PRESENT"
  | "OVERTIME_OVER_MEASURED";

export interface ComputedPayslip {
  lines: ComputedLine[];
  anomalies: Anomaly[];
  base: string;
  allowances: string;
  earnings: string;
  deductions: string;
  net: string;
  hasExceptions: boolean;
}

// ───────── dates (calendar arithmetic only) ─────────

const toUtc = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10));
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDay = (ymd: string, n: number) => fromUtc(toUtc(ymd) + n * 86_400_000);
/** Inclusive calendar-day count (UTC midnights, so DST never shifts it). */
export const daysBetween = (from: string, to: string) =>
  to < from ? 0 : Math.round((toUtc(to) - toUtc(from)) / 86_400_000) + 1;
const weekday = (ymd: string) => new Date(toUtc(ymd)).getUTCDay();
const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const maxD = (a: string, b: string) => (a > b ? a : b);
const minD = (a: string, b: string) => (a < b ? a : b);

const scheduledMinutes = (s: { startTime: string; endTime: string } | null) => {
  if (!s) return 480;
  const m = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
  const v = m(s.endTime) - m(s.startTime);
  return v > 0 ? v : 480;
};

/** Salary segments inside the employment window of the period (a change splits the period at effectiveFrom). */
export function salarySegments(i: PayslipInputs) {
  const from = maxD(i.period.from, i.employee.hireDate);
  const to = i.employee.endDate ? minD(i.period.to, i.employee.endDate) : i.period.to;
  if (to < from) return [];
  const rows = [...i.salaries].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const out: { from: string; to: string; base: string; allowances: string }[] = [];
  rows.forEach((r, k) => {
    const next = rows[k + 1];
    const segFrom = maxD(r.effectiveFrom, from);
    const segTo = next ? minD(addDay(next.effectiveFrom, -1), to) : to;
    if (segTo >= segFrom) out.push({ from: segFrom, to: segTo, base: r.base, allowances: r.allowances });
  });
  return out;
}

export function computePayslip(i: PayslipInputs, policy: Policy): ComputedPayslip {
  const lines: ComputedLine[] = [];
  const anomalies = new Set<Anomaly>();
  const periodDays = daysBetween(i.period.from, i.period.to);
  const segments = salarySegments(i);
  if (segments.length === 0) anomalies.add("NO_SALARY");
  const segmentOn = (d: string) => segments.find((s) => d >= s.from && d <= s.to) ?? null;
  const rateOn = (d: string) => {
    const s = segmentOn(d);
    return s ? dayRate(s.base, policy.daysPerMonth) : null;
  };
  const employedWholePeriod =
    i.employee.hireDate <= i.period.from && (!i.employee.endDate || i.employee.endDate >= i.period.to);

  // ── earnings: base and allowances, each merged over consecutive segments with the same amount (a full period
  //    of one amount is exactly that amount, even when the other one changed mid-month)
  const runs = (pick: (s: (typeof segments)[number]) => string) => {
    const out: { from: string; to: string; amount: string }[] = [];
    for (const s of segments) {
      const last = out.at(-1);
      if (last && D(last.amount).eq(D(pick(s))) && addDay(last.to, 1) === s.from) last.to = s.to;
      else out.push({ from: s.from, to: s.to, amount: pick(s) });
    }
    return out;
  };
  for (const [key, rule, title, pick] of [
    ["BASE", "BASE", "الراتب الأساسي", (s: (typeof segments)[number]) => s.base],
    ["ALLOWANCE", "ALLOWANCE", "البدلات", (s: (typeof segments)[number]) => s.allowances],
  ] as const)
    for (const r of runs(pick)) {
      if (!D(r.amount).gt(0)) continue;
      const days = daysBetween(r.from, r.to);
      const part = days < periodDays ? ` (${days} يوم)` : "";
      const x = prorateLine(r.amount, days, periodDays);
      lines.push(line(`${key}:${r.from}`, "EARNING", rule, `${title}${part}`, x.qty, x.rate, x.amount));
    }

  const inPeriod = (d: string) => d >= i.period.from && d <= i.period.to && !!segmentOn(d);
  const confirmed = (kind: PayslipInputs["exceptions"][number]["kind"]) =>
    i.exceptions
      .filter((e) => e.kind === kind && e.status === "CONFIRMED" && inPeriod(e.workDate))
      .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id.localeCompare(b.id));
  const dayOf = (d: string) => i.days.find((x) => x.workDate === d);
  const isWorkDay = (d: string) => !i.holidays.includes(d) && !(i.schedule?.weekendDays ?? [5]).includes(weekday(d));
  // one unpaid-leave deduction per date even when two leave records overlap (the first by id is the evidence)
  const unpaidByDate = new Map<string, string>();
  const leaveDays = new Set<string>();
  for (const l of [...i.leaves].sort((a, b) => a.id.localeCompare(b.id)))
    for (let d = maxD(l.from, i.period.from); d <= minD(l.to, i.period.to); d = addDay(d, 1)) {
      leaveDays.add(d);
      if (l.type === "UNPAID" && inPeriod(d) && isWorkDay(d) && !unpaidByDate.has(d)) unpaidByDate.set(d, l.id);
    }
  const unpaidDates = new Set([...unpaidByDate.entries()].map(([d, leaveId]) => `${leaveId}|${d}`));

  const deduct = (
    key: string,
    rule: RuleKind,
    label: string,
    qtyDays: string,
    date: string,
    evType: string,
    evId: string,
  ) => {
    const rate = rateOn(date);
    if (!rate) return;
    const qty = round3(qtyDays);
    lines.push(line(key, "DEDUCTION", rule, label, qty, rate, lineAmount(qty, rate), evType, evId));
  };

  // ── late arrival (confirmed exceptions; minutes from the day; free lates waive first-tier days in date order)
  const late = ruleOf(policy.rules, "LATE_TIER");
  if (late) {
    let free = late.freeLatesPerMonth;
    for (const e of confirmed("LATE_ARRIVAL")) {
      const min = dayOf(e.workDate)?.lateMinutes ?? 0;
      const t = tierFor(min, late.graceMinutes, late.tiers);
      if (!t.days) continue;
      if (t.index === 0 && free > 0) {
        free -= 1;
        continue;
      }
      deduct(
        `LATE_TIER:${e.id}`,
        "LATE_TIER",
        `تأخير ${min} دقيقة — ${dm(e.workDate)}`,
        t.days,
        e.workDate,
        "AttendanceException",
        e.id,
      );
    }
  }
  // ── early leave
  const early = ruleOf(policy.rules, "EARLY_LEAVE");
  if (early)
    for (const e of confirmed("EARLY_LEAVE")) {
      const min = dayOf(e.workDate)?.earlyLeaveMinutes ?? 0;
      const t = tierFor(min, early.graceMinutes, early.tiers);
      if (t.days)
        deduct(
          `EARLY_LEAVE:${e.id}`,
          "EARLY_LEAVE",
          `انصراف بدري ${min} دقيقة — ${dm(e.workDate)}`,
          t.days,
          e.workDate,
          "AttendanceException",
          e.id,
        );
    }
  // ── unpaid leave (each working day), then absences on other days
  for (const k of [...unpaidDates].sort()) {
    const [leaveId, d] = k.split("|") as [string, string];
    deduct(
      `UNPAID_LEAVE:${leaveId}:${d}`,
      "UNPAID_LEAVE",
      `إجازة بدون مرتب — ${dm(d)}`,
      "1",
      d,
      "LeaveRecord",
      leaveId,
    );
  }
  const absence = ruleOf(policy.rules, "ABSENCE");
  if (absence)
    for (const e of confirmed("ABSENCE"))
      if (leaveDays.has(e.workDate)) {
        if (!unpaidByDate.has(e.workDate)) anomalies.add("LEAVE_AND_ABSENCE");
      }
      // what is known today wins over the day the absence was confirmed: a holiday entered later (Eid), a weekend,
      // or punches that arrived with a later export. Nothing is deducted; the payslip is flagged for a look.
      else if (!isWorkDay(e.workDate)) anomalies.add("ABSENCE_NOT_A_WORK_DAY");
      else if (dayOf(e.workDate)?.present) anomalies.add("ABSENCE_BUT_PRESENT");
      else
        deduct(
          `ABSENCE:${e.id}`,
          "ABSENCE",
          `غياب — ${dm(e.workDate)}`,
          absence.multiplier,
          e.workDate,
          "AttendanceException",
          e.id,
        );
  // ── daily reports: at most one deduction per work date
  const rep = ruleOf(policy.rules, "MISSING_REPORT");
  if (rep) {
    const seen = new Set<string>();
    for (const r of [...i.reports].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id.localeCompare(b.id))) {
      if (!inPeriod(r.workDate) || seen.has(r.workDate)) continue;
      if (!(rep.statuses as string[]).includes(r.status)) continue;
      seen.add(r.workDate);
      const what = r.status === "MISSING" ? "مش متسلم" : "مرفوض";
      deduct(
        `MISSING_REPORT:${r.id}`,
        "MISSING_REPORT",
        `ديلي ريبورت ${what} — ${dm(r.workDate)}`,
        rep.days,
        r.workDate,
        "DailyReport",
        r.id,
      );
    }
  }
  // ── missed location checks (confirmed only)
  const ping = ruleOf(policy.rules, "MISSED_PING");
  if (ping)
    for (const e of confirmed("PING_MISSED"))
      deduct(
        `MISSED_PING:${e.id}`,
        "MISSED_PING",
        `ما أكدش مكانه — ${dm(e.workDate)}`,
        ping.days,
        e.workDate,
        "AttendanceException",
        e.id,
      );

  // ── overtime: approved requests (or measured minutes after the schedule end when no approval is required)
  const ot = ruleOf(policy.rules, "OVERTIME");
  if (ot) {
    const items = ot.requiresApproval
      ? i.overtime.map((o) => ({
          key: o.id,
          date: o.workDate,
          minutes: Math.min(o.minutes, o.measured ?? o.minutes),
          approved: o.minutes,
          schedule: o.schedule === undefined ? i.schedule : o.schedule,
          type: "OvertimeRequest",
        }))
      : i.days
          .filter((x) => x.overtimeMinutes > 0)
          .map((x) => ({
            key: x.id,
            date: x.workDate,
            minutes: x.overtimeMinutes,
            approved: x.overtimeMinutes,
            schedule: i.schedule,
            type: "AttendanceDay",
          }));
    for (const o of items.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))) {
      const seg = segmentOn(o.date);
      if (!seg || !inPeriod(o.date) || o.approved <= 0) continue;
      const capped = o.minutes < o.approved;
      if (capped) anomalies.add("OVERTIME_OVER_MEASURED");
      const rate = overtimeRate(seg.base, policy.daysPerMonth, scheduledMinutes(o.schedule), ot.multiplier);
      const qty = round3(D(String(o.minutes)).div(60));
      lines.push(
        line(
          `OVERTIME:${o.key}`,
          "EARNING",
          "OVERTIME",
          capped
            ? `أوفر تايم ${o.minutes} دقيقة (المعتمد ${o.approved}، والمتسجل ${o.minutes}) — ${dm(o.date)}`
            : `أوفر تايم ${o.minutes} دقيقة — ${dm(o.date)}`,
          qty,
          rate,
          lineAmount(qty, rate),
          o.type,
          o.key,
        ),
      );
    }
  }

  // ── fixed incentives (whole period only)
  const ruleDeductions = lines.filter((l) => l.kind === "DEDUCTION");
  policy.rules.forEach((r, k) => {
    if (r.kind !== "FIXED_INCENTIVE" || !employedWholePeriod || segments.length === 0) return;
    const ok =
      r.condition === "NO_DEDUCTIONS"
        ? ruleDeductions.length === 0
        : !ruleDeductions.some((l) => ["ABSENCE", "UNPAID_LEAVE", "LATE_TIER"].includes(l.ruleKind));
    if (ok)
      lines.push(
        line(`FIXED_INCENTIVE:${k}`, "EARNING", "FIXED_INCENTIVE", r.label, D("1"), D(r.amount), round2(r.amount)),
      );
  });

  // ── manual lines and carried adjustments
  for (const m of i.manual)
    lines.push({
      ...line(m.lineKey, m.kind, m.ruleKind, m.label, D("1"), D(m.amount), round2(m.amount)),
      isManual: true,
      note: m.note,
    });
  for (const a of [...i.adjustments].sort((x, y) => x.id.localeCompare(y.id))) {
    const amt = D(a.amount);
    lines.push(
      line(
        `ADJUSTMENT:${a.id}`,
        amt.isNegative() ? "DEDUCTION" : "EARNING",
        "ADJUSTMENT",
        `تسوية من شهر سابق: ${a.reason}`,
        D("1"),
        amt.abs(),
        round2(amt.abs()),
        "PayrollAdjustment",
        a.id,
      ),
    );
  }

  // ── anomalies
  if (i.exceptions.some((e) => e.status === "OPEN" && inPeriod(e.workDate))) anomalies.add("OPEN_EXCEPTIONS");
  if (i.reports.some((r) => (r.status === "SUBMITTED" || r.status === "INCOMPLETE") && inPeriod(r.workDate)))
    anomalies.add("UNREVIEWED_REPORTS");
  if (!i.employee.hasUser && i.days.length === 0 && segments.length) anomalies.add("NO_ATTENDANCE_SOURCE");
  // never folded away as "clean": people without an account, new hires, and salaries that changed this month
  if (!i.employee.hasUser && segments.length) anomalies.add("NO_ACCOUNT");
  if (i.employee.hireDate > i.period.from && i.employee.hireDate <= i.period.to) anomalies.add("NEW_HIRE");
  if (i.salaries.some((s) => s.effectiveFrom > i.period.from && s.effectiveFrom <= i.period.to))
    anomalies.add("SALARY_CHANGE");
  const disciplinary = sum(
    lines
      .filter((l) => ["LATE_TIER", "EARLY_LEAVE", "MISSING_REPORT", "MISSED_PING"].includes(l.ruleKind))
      .map((l) => l.qty),
  );
  if (disciplinary.gt(5)) anomalies.add("DISCIPLINARY_OVER_5_DAYS");

  const t = payslipTotals(lines);
  if (t.net.isNegative()) anomalies.add("NEGATIVE_NET");
  const last = segments.at(-1);
  return {
    lines,
    anomalies: [...anomalies].sort(),
    base: round2(last?.base ?? "0").toFixed(2),
    allowances: round2(last?.allowances ?? "0").toFixed(2),
    earnings: t.earnings.toFixed(2),
    deductions: t.deductions.toFixed(2),
    net: t.net.toFixed(2),
    hasExceptions: t.deductions.gt(0) || anomalies.size > 0 || i.manual.length > 0 || i.adjustments.length > 0,
  };
}

function line(
  lineKey: string,
  kind: LineKind,
  ruleKind: RuleKind,
  label: string,
  qty: DecimalLike,
  rate: DecimalLike,
  amount: DecimalLike,
  evidenceType: string | null = null,
  evidenceId: string | null = null,
): ComputedLine {
  return {
    lineKey,
    kind,
    ruleKind,
    label,
    qty: D(qty).toFixed(3),
    rate: D(rate).toFixed(4),
    amount: round2(amount).toFixed(2),
    evidenceType,
    evidenceId,
    isManual: false,
    note: null,
  };
}

// ───────── determinism ─────────

/** JSON with sorted keys (arrays keep their order — the caller sorts them via `canonicalInputs`). */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** Inputs with every list in a fixed order (by id / key), so the hash never depends on query order. */
export function canonicalInputs(i: PayslipInputs): PayslipInputs {
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
  return {
    ...i,
    salaries: [...i.salaries].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)),
    holidays: [...i.holidays].sort(),
    days: byId(i.days),
    exceptions: byId(i.exceptions),
    leaves: byId(i.leaves),
    reports: byId(i.reports),
    overtime: byId(i.overtime),
    manual: [...i.manual].sort((a, b) => a.lineKey.localeCompare(b.lineKey)),
    adjustments: byId(i.adjustments),
    schedule: i.schedule ? { ...i.schedule, weekendDays: [...i.schedule.weekendDays].sort() } : null,
  };
}

/** Bumped whenever the rules' code changes what the same inputs produce (the hash then differs too). */
export const COMPUTE_VERSION = 2;

export const hashInputs = (i: PayslipInputs, policy: Policy) =>
  createHash("sha256")
    .update(stable({ v: COMPUTE_VERSION, inputs: canonicalInputs(i), policy }))
    .digest("hex");
