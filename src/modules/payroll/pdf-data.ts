/** Data for the payslip PDF (worker side). */
import type { db as Db } from "@/lib/db";
import { getSettings } from "@/modules/settings/service";
import type { PayslipPdfData } from "@/pdf/templates/payslip";

export async function buildPayslipPdfData(client: typeof Db, payslipId: string): Promise<PayslipPdfData> {
  const p = await client.payslip.findUniqueOrThrow({
    where: { id: payslipId },
    select: {
      employeeNameSnapshot: true,
      employeeCodeSnapshot: true,
      jobTitleSnapshot: true,
      earnings: true,
      deductions: true,
      net: true,
      adjustedAfterApproval: true,
      run: { select: { periodYear: true, periodMonth: true, status: true } },
      lines: {
        orderBy: [{ kind: "desc" }, { lineKey: "asc" }],
        select: { kind: true, label: true, qty: true, amount: true, note: true, isManual: true },
      },
    },
  });
  const s = await getSettings(client, ["company.name", "company.address", "company.phone"]);
  return {
    company: { name: s["company.name"], address: s["company.address"], phone: s["company.phone"] },
    draft: !["DISPUTE_WINDOW", "LOCKED", "PAID"].includes(p.run.status),
    month: `${String(p.run.periodMonth).padStart(2, "0")}/${p.run.periodYear}`,
    employee: { name: p.employeeNameSnapshot, code: p.employeeCodeSnapshot, jobTitle: p.jobTitleSnapshot },
    lines: p.lines.map((l) => ({
      kind: l.kind,
      label: l.label,
      qty: l.qty.toFixed(3).replace(/\.?0+$/, ""),
      amount: l.amount.toFixed(2),
      note: l.isManual ? l.note : null,
    })),
    earnings: p.earnings.toFixed(2),
    deductions: p.deductions.toFixed(2),
    net: p.net.toFixed(2),
    adjusted: p.adjustedAfterApproval,
    status: p.run.status,
  };
}
