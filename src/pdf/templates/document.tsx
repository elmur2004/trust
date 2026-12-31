/** Quotation (كوتيشن) and invoice (فاتورة) PDFs: one simple branded document with lines, totals and terms. */
import { formatEGP, formatQty, formatRate } from "@/lib/money";
import { Egp, PdfLayout, type Company } from "../layout";

export interface DocumentPdfData {
  kind: "quotation" | "invoice";
  draft: boolean;
  /** Replaces the draft watermark (a discarded quotation). */
  watermark?: string | null;
  /** Quotations: where it stands, in words and colour. */
  status?: { label: string; color: string };
  company: Company;
  number: string | null;
  date: string;
  validUntil?: string | null;
  dueDate?: string | null;
  client: { name: string; phone: string | null; address: string | null } | null;
  lines: { description: string; qty: string; unit?: string; unitPrice: string; lineTotal: string }[];
  subtotal: string;
  discount: string;
  total: string;
  terms?: string | null;
}

const TITLE = { quotation: "عرض سعر (كوتيشن)", invoice: "فاتورة" } as const;
const n = (x: string) => <span className="num">{x}</span>;

export function DocumentPdf({ d }: { d: DocumentPdfData }) {
  return (
    <PdfLayout
      title={`${TITLE[d.kind]} ${d.number ?? ""}`}
      company={d.company}
      draft={d.watermark ?? (d.draft ? "مسودة" : null)}
    >
      <h1 style={{ fontSize: "16pt", marginTop: 4 }}>{TITLE[d.kind]}</h1>
      <dl className="meta">
        <div>
          <dt>الرقم:</dt>
          <dd className="num">{d.number ?? "—"}</dd>
        </div>
        <div>
          <dt>التاريخ:</dt>
          <dd className="num">{d.date}</dd>
        </div>
        <div>
          <dt>العميل:</dt>
          <dd>{d.client?.name ?? "—"}</dd>
        </div>
        {d.status ? (
          <div>
            <dt>الحالة:</dt>
            <dd style={{ color: d.status.color }}>{d.status.label}</dd>
          </div>
        ) : null}
        {d.client?.phone ? (
          <div>
            <dt>الموبايل:</dt>
            <dd className="num">{d.client.phone}</dd>
          </div>
        ) : null}
        {d.validUntil ? (
          <div>
            <dt>ساري حتى:</dt>
            <dd className="num">{d.validUntil}</dd>
          </div>
        ) : null}
        {d.dueDate ? (
          <div>
            <dt>تاريخ الاستحقاق:</dt>
            <dd className="num">{d.dueDate}</dd>
          </div>
        ) : null}
      </dl>
      <table>
        <thead>
          <tr>
            <th style={{ width: "6%" }}>م</th>
            <th>البيان</th>
            <th className="n" style={{ width: "12%" }}>
              الكمية
            </th>
            <th className="n" style={{ width: "16%" }}>
              سعر الوحدة
            </th>
            <th className="n" style={{ width: "18%" }}>
              الإجمالي
            </th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i}>
              <td className="num">{i + 1}</td>
              <td>{l.description}</td>
              <td className="n">
                {n(formatQty(l.qty))}
                {l.unit ? ` ${l.unit}` : ""}
              </td>
              <td className="n">{n(formatRate(l.unitPrice))}</td>
              <td className="n">{n(formatEGP(l.lineTotal, { withCurrency: false }))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="totals">
        <div>
          <span className="muted">الإجمالي قبل الخصم</span>
          <Egp value={d.subtotal} />
        </div>
        {d.discount !== "0.00" ? (
          <div>
            <span className="muted">خصم</span>
            <Egp value={d.discount} minus />
          </div>
        ) : null}
        <div className="grand">
          <span>المطلوب</span>
          <Egp value={d.total} />
        </div>
      </div>
      {d.terms ? (
        <div className="terms">
          <h3 style={{ fontSize: "11pt", marginBottom: 4 }}>الشروط</h3>
          <p className="small" style={{ whiteSpace: "pre-line" }}>
            {d.terms}
          </p>
        </div>
      ) : null}
    </PdfLayout>
  );
}
