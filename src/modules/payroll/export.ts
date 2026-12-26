/**
 * Payroll exports (xlsx): the run summary (one row per employee), the bank transfer sheet, the cash sheet with a signature column, and the accounting summary
 * (totals per rule and per payment method). Available once the owner approved the run; payment details come
 * from the payslip snapshot taken at compute (a later bank change never redirects an approved run). Amounts are computed with
 * money.ts; cells get the final 2-dp values (Excel needs numbers to sum them).
 */
import "server-only";
import ExcelJS from "exceljs";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Conflict, NotFound } from "@/lib/errors";
import { round2, sum } from "@/lib/money";
import { isPayrollFrozen } from "./frozen";

export const EXPORT_KINDS = ["summary", "bank", "cash", "journal"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

const RULE_AR: Record<string, string> = {
  BASE: "الأساسي",
  ALLOWANCE: "البدلات",
  LATE_TIER: "تأخير",
  EARLY_LEAVE: "انصراف بدري",
  ABSENCE: "غياب",
  UNPAID_LEAVE: "إجازة بدون مرتب",
  MISSING_REPORT: "ديلي ريبورت",
  MISSED_PING: "تأكيد المكان",
  OVERTIME: "أوفر تايم",
  FIXED_INCENTIVE: "حوافز",
  MANUAL: "سطور يدوية",
  CUSTODY: "خصم عهدة",
  ADJUSTMENT: "تسويات",
};
const METHOD_AR: Record<string, string> = {
  CASH: "كاش",
  BANK_TRANSFER: "تحويل بنكي",
  INSTAPAY: "إنستاباي",
  CHEQUE: "شيك",
  ONLINE: "أونلاين",
};
/** Output only: the value is already rounded to 2 dp by money.ts. */
const cell = (v: { toString(): string }) => Number(round2(v.toString()).toFixed(2));
const MONEY_FMT = "#,##0.00";

export async function exportRun(ctx: Ctx, runId: string, kind: ExportKind) {
  assertCan(ctx, "payroll.view");
  const run = await db.payrollRun.findUnique({
    where: { id: runId },
    select: { periodYear: true, periodMonth: true, status: true },
  });
  if (!run) throw NotFound("كشف المرتبات");
  if (!isPayrollFrozen(run.status)) throw Conflict("RUN_STATE", "الكشوف بتطلع بعد اعتماد المالك");
  const payslips = await db.payslip.findMany({
    where: { runId },
    orderBy: { employeeCodeSnapshot: "asc" },
    select: {
      employeeCodeSnapshot: true,
      employeeNameSnapshot: true,
      jobTitleSnapshot: true,
      earnings: true,
      deductions: true,
      net: true,
      paymentMethodSnapshot: true,
      bankNameSnapshot: true,
      bankAccountNoSnapshot: true,
      lines: { select: { kind: true, ruleKind: true, amount: true } },
    },
  });
  const month = `${String(run.periodMonth).padStart(2, "0")}-${run.periodYear}`;
  const wb = new ExcelJS.Workbook();
  wb.creator = "TRUST";
  const sheetName = { summary: "الكشف", bank: "البنك", cash: "الكاش", journal: "الملخص" }[kind];
  const ws = wb.addWorksheet(sheetName, {
    views: [{ rightToLeft: true }],
  });
  const header = (cols: { header: string; key: string; width: number }[]) => {
    ws.columns = cols;
    ws.getRow(1).font = { bold: true };
  };
  if (kind === "summary") {
    // one column per rule group present; a group that adds and deducts gets one column for each side
    const sides = ["EARNING", "DEDUCTION"] as const;
    const groups = sides.flatMap((side) =>
      Object.keys(RULE_AR)
        .filter((rule) => payslips.some((p) => p.lines.some((l) => l.ruleKind === rule && l.kind === side)))
        .map((rule) => ({ rule, side, key: `${side}:${rule}` })),
    );
    // manual lines and adjustments can be either, so their column always says which side it is
    const either = (rule: string) => rule === "MANUAL" || rule === "ADJUSTMENT";
    const money = [
      ...groups.map((g) => ({
        header: either(g.rule) ? `${RULE_AR[g.rule]} (${g.side === "EARNING" ? "استحقاق" : "خصم"})` : RULE_AR[g.rule]!,
        key: g.key,
      })),
      { header: "الاستحقاقات", key: "earnings" },
      { header: "الخصومات", key: "deductions" },
      { header: "الصافي", key: "net" },
    ].map((c) => ({ ...c, width: 16 }));
    header([
      { header: "الكود", key: "code", width: 12 },
      { header: "الاسم", key: "name", width: 30 },
      { header: "الوظيفة", key: "job", width: 20 },
      ...money,
      { header: "طريقة القبض", key: "method", width: 16 },
      { header: "البنك", key: "bank", width: 20 },
      { header: "رقم الحساب", key: "account", width: 24 },
    ]);
    const of = (p: (typeof payslips)[number], rule: string, side: string) =>
      sum(p.lines.filter((l) => l.ruleKind === rule && l.kind === side).map((l) => l.amount.toString()));
    for (const p of payslips)
      ws.addRow({
        code: p.employeeCodeSnapshot,
        name: p.employeeNameSnapshot,
        job: p.jobTitleSnapshot ?? "",
        ...Object.fromEntries(groups.map((g) => [g.key, cell(of(p, g.rule, g.side))])),
        earnings: cell(p.earnings),
        deductions: cell(p.deductions),
        net: cell(p.net),
        method: METHOD_AR[p.paymentMethodSnapshot ?? "CASH"] ?? "",
        bank: p.bankNameSnapshot ?? "",
        account: p.bankAccountNoSnapshot ?? "",
      });
    const t = ws.addRow({
      name: "الإجمالي",
      ...Object.fromEntries(groups.map((g) => [g.key, cell(sum(payslips.map((p) => of(p, g.rule, g.side))))])),
      earnings: cell(sum(payslips.map((p) => p.earnings.toString()))),
      deductions: cell(sum(payslips.map((p) => p.deductions.toString()))),
      net: cell(sum(payslips.map((p) => p.net.toString()))),
    });
    t.font = { bold: true };
    for (const c of money) ws.getColumn(c.key).numFmt = MONEY_FMT;
  } else if (kind === "bank" || kind === "cash") {
    const rows = payslips.filter((p) =>
      kind === "bank" ? p.paymentMethodSnapshot === "BANK_TRANSFER" : p.paymentMethodSnapshot !== "BANK_TRANSFER",
    );
    header(
      kind === "bank"
        ? [
            { header: "الكود", key: "code", width: 12 },
            { header: "الاسم", key: "name", width: 30 },
            { header: "البنك", key: "bank", width: 20 },
            { header: "رقم الحساب", key: "account", width: 24 },
            { header: "الصافي", key: "net", width: 16 },
          ]
        : [
            { header: "الكود", key: "code", width: 12 },
            { header: "الاسم", key: "name", width: 30 },
            { header: "طريقة القبض", key: "method", width: 16 },
            // InstaPay, online and cheque payees are paid from this sheet too: where to send it
            { header: "البنك", key: "bank", width: 20 },
            { header: "رقم الحساب", key: "account", width: 24 },
            { header: "الصافي", key: "net", width: 16 },
            { header: "التوقيع", key: "sign", width: 24 },
          ],
    );
    for (const p of rows)
      ws.addRow({
        code: p.employeeCodeSnapshot,
        name: p.employeeNameSnapshot,
        bank: p.bankNameSnapshot ?? "",
        account: p.bankAccountNoSnapshot ?? "",
        method: METHOD_AR[p.paymentMethodSnapshot ?? "CASH"] ?? p.paymentMethodSnapshot ?? "",
        net: cell(p.net),
        sign: "",
      });
    const total = round2(sum(rows.map((p) => p.net.toString())));
    const t = ws.addRow({ name: "الإجمالي", net: cell(total) });
    t.font = { bold: true };
    ws.getColumn("net").numFmt = MONEY_FMT;
  } else {
    header([
      { header: "البند", key: "label", width: 28 },
      { header: "استحقاقات", key: "earn", width: 16 },
      { header: "خصومات", key: "ded", width: 16 },
    ]);
    const lines = payslips.flatMap((p) => p.lines);
    for (const rule of Object.keys(RULE_AR)) {
      const of = (k: "EARNING" | "DEDUCTION") =>
        round2(sum(lines.filter((l) => l.ruleKind === rule && l.kind === k).map((l) => l.amount.toString())));
      const earn = of("EARNING");
      const ded = of("DEDUCTION");
      if (earn.isZero() && ded.isZero()) continue;
      ws.addRow({ label: RULE_AR[rule], earn: cell(earn), ded: cell(ded) });
    }
    const te = round2(sum(payslips.map((p) => p.earnings.toString())));
    const td = round2(sum(payslips.map((p) => p.deductions.toString())));
    const tot = ws.addRow({ label: "الإجمالي", earn: cell(te), ded: cell(td) });
    tot.font = { bold: true };
    ws.addRow({});
    const h2 = ws.addRow({ label: "الصافي حسب طريقة القبض", earn: "الصافي" });
    h2.font = { bold: true };
    for (const m of Object.keys(METHOD_AR)) {
      const net = round2(sum(payslips.filter((p) => p.paymentMethodSnapshot === m).map((p) => p.net.toString())));
      if (!net.isZero()) ws.addRow({ label: METHOD_AR[m], earn: cell(net) });
    }
    const net = ws.addRow({ label: "صافي الكشف", earn: cell(round2(te.minus(td))) });
    net.font = { bold: true };
    ws.getColumn("earn").numFmt = MONEY_FMT;
    ws.getColumn("ded").numFmt = MONEY_FMT;
  }
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return { filename: `payroll-${month}-${kind}.xlsx`, buf };
}
