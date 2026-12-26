/** Payslip (قسيمة المرتب) PDF: employee, month, earnings and deductions with their basis, totals. */
import { formatEGP } from "@/lib/money";
import { dmy } from "@/lib/time";
import { PdfLayout, type Company } from "../layout";

export interface PayslipPdfData {
  company: Company;
  draft: boolean;
  month: string;
  employee: { name: string; code: string; jobTitle: string | null };
  lines: { kind: "EARNING" | "DEDUCTION"; label: string; qty: string; amount: string; note: string | null }[];
  earnings: string;
  deductions: string;
  net: string;
  adjusted: boolean;
  status: string;
  /** The planned payout day; the day it was paid once the run is PAID. */
  payoutDate: string | null;
}

const n = (x: string) => <span className="num">{x}</span>;

export function PayslipPdf({ d }: { d: PayslipPdfData }) {
  const group = (kind: "EARNING" | "DEDUCTION", title: string, total: string) => (
    <div className="section">
      <h2>
        <span>{title}</span>
        {n(formatEGP(total))}
      </h2>
      <table>
        <thead>
          <tr>
            <th>البيان</th>
            <th className="n" style={{ width: "14%" }}>
              الكمية
            </th>
            <th className="n" style={{ width: "22%" }}>
              المبلغ
            </th>
          </tr>
        </thead>
        <tbody>
          {d.lines
            .filter((l) => l.kind === kind)
            .map((l, k) => (
              <tr key={k}>
                <td>
                  {l.label}
                  {l.note ? <div className="muted small">{l.note}</div> : null}
                </td>
                <td className="n">{n(l.qty)}</td>
                <td className="n">{n(formatEGP(l.amount))}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <PdfLayout
      title={`قسيمة المرتب ${d.month} — ${d.employee.name}`}
      company={d.company}
      draft={d.draft ? "مسودة" : null}
    >
      <h1 style={{ fontSize: "16pt", marginTop: 4 }}>قسيمة المرتب</h1>
      <dl className="meta">
        <div>
          <dt>الشهر:</dt>
          <dd className="num">{d.month}</dd>
        </div>
        <div>
          <dt>الموظف:</dt>
          <dd>{d.employee.name}</dd>
        </div>
        <div>
          <dt>الكود:</dt>
          <dd className="num">{d.employee.code}</dd>
        </div>
        {d.payoutDate ? (
          <div>
            <dt>{d.status === "PAID" ? "اتصرف يوم:" : "ميعاد الصرف:"}</dt>
            <dd className="num">{dmy(d.payoutDate)}</dd>
          </div>
        ) : null}
        {d.employee.jobTitle ? (
          <div>
            <dt>الوظيفة:</dt>
            <dd>{d.employee.jobTitle}</dd>
          </div>
        ) : null}
      </dl>
      {group("EARNING", "الاستحقاقات", d.earnings)}
      {group("DEDUCTION", "الخصومات", d.deductions)}
      <div className="totals">
        <div>
          <span>الاستحقاقات</span>
          {n(formatEGP(d.earnings))}
        </div>
        <div>
          <span>الخصومات</span>
          {n(formatEGP(d.deductions))}
        </div>
        <div className="grand">
          <span>الصافي</span>
          {n(formatEGP(d.net))}
        </div>
      </div>
      {d.adjusted ? <p className="muted small">عُدّلت هذه القسيمة بعد الاعتماد بناءً على اعتراض.</p> : null}
    </PdfLayout>
  );
}
