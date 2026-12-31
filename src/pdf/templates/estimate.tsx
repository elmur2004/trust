/**
 * The four estimate PDFs (docs/modules/03-estimates-boq.md "PDF templates"):
 * client-summary (section totals), client-detailed (every line), internal-costing (cost split, contractors,
 * margin — never sent to clients), materials-list (BOM roll-up for purchasing).
 */
import { formatEGP, formatQty, formatRate } from "@/lib/money";
import type { EstimatePdfData } from "@/modules/estimates/pdf-data";
import { Egp, PdfLayout } from "../layout";
import { ClientEstimatePdf } from "./estimate-client";

const TITLES: Record<EstimatePdfData["variant"], string> = {
  "client-summary": "مقايسة — ملخص",
  "client-detailed": "مقايسة تفصيلية",
  "internal-costing": "تكلفة داخلية",
  "materials-list": "كشف الخامات",
};

const money = (x: string) => <Egp value={x} />;
const plain = (x: string) => <span className="num">{formatEGP(x, { withCurrency: false })}</span>;
const rate = (x: string) => <span className="num">{formatRate(x)}</span>;
const qty = (x: string) => <span className="num">{formatQty(x)}</span>;

function Meta({ d }: { d: EstimatePdfData }) {
  const e = d.estimate;
  return (
    <>
      <h1 style={{ fontSize: "16pt", marginTop: 4 }}>
        {TITLES[d.variant]} — {e.title}
      </h1>
      <dl className="meta">
        <div>
          <dt>رقم المقايسة:</dt>
          <dd className="num">
            {e.number ?? "—"} · v{e.versionNo}
          </dd>
        </div>
        <div>
          <dt>التاريخ:</dt>
          <dd className="num">{e.date}</dd>
        </div>
        <div>
          <dt>العميل:</dt>
          <dd>{e.client?.name ?? "—"}</dd>
        </div>
        <div>
          <dt>المنطقة:</dt>
          <dd>{e.region}</dd>
        </div>
        {e.client?.phone ? (
          <div>
            <dt>الموبايل:</dt>
            <dd className="num">{e.client.phone}</dd>
          </div>
        ) : null}
        {e.areaM2 ? (
          <div>
            <dt>المساحة:</dt>
            <dd>
              <span className="num">{formatQty(e.areaM2)}</span> م²
            </dd>
          </div>
        ) : null}
        {e.validUntil ? (
          <div>
            <dt>سارية حتى:</dt>
            <dd className="num">{e.validUntil}</dd>
          </div>
        ) : null}
      </dl>
    </>
  );
}

function Totals({ d }: { d: EstimatePdfData }) {
  const t = d.totals;
  return (
    <div className="totals">
      {t.internal ? (
        <>
          <div>
            <span className="muted">إجمالي الخامات</span>
            {money(t.internal.subtotalMaterials)}
          </div>
          <div>
            <span className="muted">إجمالي المصنعيات</span>
            {money(t.internal.subtotalLabor)}
          </div>
        </>
      ) : null}
      <div>
        <span className="muted">إجمالي الأعمال</span>
        {money(t.directCost)}
      </div>
      <div>
        <span className="muted">
          نسبة الإشراف (<span className="num">{t.supervisionPct}%</span>
          {t.clientMaterials?.supervised ? " على الأعمال وخامات العميل" : ""})
        </span>
        {money(t.supervisionAmount)}
      </div>
      {t.discount !== "0.00" ? (
        <div>
          <span className="muted">خصم{t.discountReason ? ` — ${t.discountReason}` : ""}</span>
          <Egp value={t.discount} minus />
        </div>
      ) : null}
      <div className="grand">
        <span>الإجمالي</span>
        {money(t.grandTotal)}
      </div>
      <ClientBuys d={d} />
      {t.internal ? (
        <>
          <div>
            <span className="muted">التكلفة المحسوبة</span>
            {money(t.internal.cost)}
          </div>
          <div>
            <span className="muted">هامش المكتب</span>
            <span>
              {money(t.internal.margin)} <span className="num">({t.internal.marginPct}%)</span>
            </span>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Terms({ d }: { d: EstimatePdfData }) {
  if (d.paymentTerms.length === 0 && !d.termsText && !d.notes) return null;
  return (
    <div className="terms">
      {d.paymentTerms.length ? (
        <>
          <h3 style={{ fontSize: "11pt", marginBottom: 4 }}>جدول الدفعات</h3>
          <table>
            <thead>
              <tr>
                <th>الدفعة</th>
                <th className="n">النسبة</th>
                <th className="n">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {d.paymentTerms.map((p, i) => (
                <tr key={i}>
                  <td>{p.label}</td>
                  <td className="n num">{p.percent}%</td>
                  <td className="n">{money(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {d.termsText ? (
        <>
          <h3 style={{ fontSize: "11pt", margin: "8px 0 4px" }}>الشروط</h3>
          <p className="small" style={{ whiteSpace: "pre-line" }}>
            {d.termsText}
          </p>
        </>
      ) : null}
      {d.notes ? (
        <p className="small muted" style={{ whiteSpace: "pre-line" }}>
          {d.notes}
        </p>
      ) : null}
    </div>
  );
}

function Summary({ d }: { d: EstimatePdfData }) {
  return (
    <table>
      <thead>
        <tr>
          <th style={{ width: "8%" }}>م</th>
          <th>بيان الأعمال</th>
          <th className="n" style={{ width: "28%" }}>
            الإجمالي
          </th>
        </tr>
      </thead>
      <tbody>
        {d.sections.map((s, i) => (
          <tr key={i}>
            <td className="num">{i + 1}</td>
            <td>{s.titleAr}</td>
            <td className="n">{money(s.subtotal)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Detailed({ d, internal }: { d: EstimatePdfData; internal: boolean }) {
  return (
    <>
      {d.sections.map((s, i) => (
        <div className="section" key={i}>
          <h2>
            <span>{s.titleAr}</span>
            {money(s.subtotal)}
          </h2>
          <table>
            <thead>
              <tr>
                <th style={{ width: "5%" }}>م</th>
                <th>البند</th>
                <th style={{ width: "8%" }}>الوحدة</th>
                <th className="n" style={{ width: "9%" }}>
                  الكمية
                </th>
                {internal ? (
                  <>
                    <th className="n">خامات/وحدة</th>
                    <th className="n">مصنعية/وحدة</th>
                    <th>المقاول</th>
                  </>
                ) : null}
                <th className="n" style={{ width: "13%" }}>
                  سعر الوحدة
                </th>
                <th className="n" style={{ width: "15%" }}>
                  الإجمالي
                </th>
              </tr>
            </thead>
            <tbody>
              {s.lines.map((l) => (
                <tr key={l.n}>
                  <td className="num">{l.n}</td>
                  <td>
                    {l.description}
                    {internal && l.internal?.overrideReason ? (
                      <div className="small muted">سعر معدّل: {l.internal.overrideReason}</div>
                    ) : null}
                  </td>
                  <td>{l.unit}</td>
                  <td className="n">{qty(l.qty)}</td>
                  {internal && l.internal ? (
                    <>
                      <td className="n">{rate(l.internal.materialUnitCost)}</td>
                      <td className="n">{rate(l.internal.laborUnitCost)}</td>
                      <td>{l.internal.contractor ?? "—"}</td>
                    </>
                  ) : null}
                  <td className="n">{rate(l.unitPrice)}</td>
                  <td className="n">{plain(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}

function Materials({ d }: { d: EstimatePdfData }) {
  return (
    <table>
      <thead>
        <tr>
          <th style={{ width: "6%" }}>م</th>
          <th>الخامة</th>
          <th style={{ width: "14%" }}>الوحدة</th>
          <th className="n" style={{ width: "20%" }}>
            الكمية الإجمالية
          </th>
        </tr>
      </thead>
      <tbody>
        {d.materials.map((m, i) => (
          <tr key={i}>
            <td className="num">{i + 1}</td>
            <td>{m.name}</td>
            <td>{m.unit}</td>
            <td className="n">{qty(m.qty)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What the client pays elsewhere for his materials, under the estimate's own total and never inside it. */
function ClientBuys({ d }: { d: EstimatePdfData }) {
  const m = d.totals.clientMaterials;
  if (!m) return null;
  return (
    <>
      <div>
        <span className="muted">خامات يشتريها العميل بنفسه (خارج المقايسة)</span>
        {money(m.total)}
      </div>
      <div>
        <span className="muted">إجمالي تكلفة التشطيب على العميل</span>
        {money(m.finishingCost)}
      </div>
    </>
  );
}

export function EstimatePdf({ d }: { d: EstimatePdfData }) {
  const internal = d.variant === "internal-costing";
  const client = d.variant === "client-summary" || d.variant === "client-detailed";
  if (client) return <ClientEstimatePdf d={d} title={`${TITLES[d.variant]} ${d.estimate.number ?? ""}`} />;
  return (
    <PdfLayout
      title={`${TITLES[d.variant]} ${d.estimate.number ?? ""}`}
      company={d.company}
      draft={d.draft ? "مسودة" : null}
    >
      <Meta d={d} />
      {internal ? <div className="internal">داخلي — ممنوع إرساله للعميل</div> : null}
      {internal ? <Detailed d={d} internal={internal} /> : null}
      {d.variant === "materials-list" ? <Materials d={d} /> : null}
      {d.variant !== "materials-list" ? <Totals d={d} /> : null}
      {internal && d.materials.length ? (
        <div className="section">
          <h2>كشف الخامات</h2>
          <Materials d={d} />
        </div>
      ) : null}
    </PdfLayout>
  );
}
