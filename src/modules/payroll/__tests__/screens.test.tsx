/** Payslip screens: a comment button per line, comments named by their line, and links to each line's source. */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import { PayslipLines } from "../components/payslip";
import { Comments, Disputes } from "../components/run";
import type { PayslipDetailDTO } from "../repo";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("../actions", () => ({}));

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

const line = (ruleKind: string, evidenceType: string | null, evidenceId: string | null, label: string) => ({
  id: label,
  lineKey: `${ruleKind}:${label}`,
  kind: "DEDUCTION" as const,
  ruleKind,
  label,
  qty: "1.000",
  rate: "100.0000",
  amount: "100.00",
  evidenceType,
  evidenceId,
  isManual: false,
  note: null,
});

const payslip = {
  id: "p1",
  run: { id: "r1" },
  employeeId: "e1",
  earnings: "0.00",
  deductions: "400.00",
  net: "0.00",
  custodyBalance: "0.00",
  notDeducted: [{ exceptionId: "x9", workDate: "2025-04-07", reason: "PRESENT" }],
  lines: [
    line("ABSENCE", "AttendanceException", "x1", "غياب"),
    line("OVERTIME", "OvertimeRequest", "o1", "أوفر تايم"),
    line("UNPAID_LEAVE", "LeaveRecord", "l1", "إجازة"),
    line("MISSING_REPORT", "DailyReport", "d1", "تقرير"),
  ],
} as unknown as PayslipDetailDTO;

describe("payslip screens", () => {
  it("opens each line's source, offers a comment per line, and says why an absence was not deducted", () => {
    const html = render(<PayslipLines p={payslip} editable={false} canComment />);
    for (const href of [
      "/payroll/evidence/AttendanceException/x1",
      "/payroll/evidence/OvertimeRequest/o1",
      "/payroll/evidence/LeaveRecord/l1",
      "/reports/d1",
      "/payroll/evidence/AttendanceException/x9",
    ])
      expect(html).toContain(`href="${href}"`);
    expect(html).toContain("تعليق على السطر — غياب");
    expect(html).toContain("غياب يوم 07/04/2025 مااتخصمش");
    expect(html).not.toContain("ABSENCE_BUT_PRESENT");
  });

  it("links each dispute on the run page to its payslip, under the anchor the notification opens", () => {
    const d = { id: "d1", payslipId: "p1", employee: "م. شيماء", reason: "ناقص", status: "PENDING" };
    const html = render(
      <Disputes runId="r1" canResolve={false} locked={false} disputes={[{ ...d, line: null } as never]} />,
    );
    expect(html).toContain('id="disputes"');
    expect(html).toContain('href="/payroll/r1/payslips/p1"');
  });

  it("names the line a comment is about", () => {
    const comment = { text: "متأكدين؟", role: "MANAGER", author: "محمود", at: "2025-05-01T10:00:00Z", resolved: false };
    const html = render(
      <Comments
        runId="r1"
        payslipId="p1"
        lines={payslip.lines}
        canComment={false}
        canResolve={false}
        comments={[
          { ...comment, id: "c1", lineKey: "ABSENCE:غياب" },
          { ...comment, id: "c2", lineKey: "LATE_TIER:gone" },
        ]}
      />,
    );
    expect(html).toContain("على: غياب");
    expect(html).toContain("على: سطر مبقاش في الحساب");
  });
});
