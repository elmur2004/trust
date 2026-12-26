/**
 * The four estimate PDFs (docs/modules/03-estimates-boq.md "PDF templates"):
 * client-summary (section totals), client-detailed (every line), internal-costing (cost split, contractors,
 * margin — never sent to clients), materials-list (BOM roll-up for purchasing).
 */
import { formatEGP, formatQty, formatRate, sharePct } from "@/lib/money";
import type { EstimatePdfData } from "@/modules/estimates/pdf-data";
import { PdfLayout } from "../layout";

const TITLES: Record<EstimatePdfData["variant"], string> = {
  "client-summary": "مقايسة — ملخص",
  "client-detailed": "مقايسة تفصيلية",
  "internal-costing": "تكلفة داخلية",
  "materials-list": "كشف الخامات",
};

const money = (x: string) => <span className="num">{formatEGP(x)}</span>;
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
          نسبة الإشراف (<span className="num">{t.supervisionPct}%</span>)
        </span>
        {money(t.supervisionAmount)}
      </div>
      {t.discount !== "0.00" ? (
        <div>
          <span className="muted">خصم{t.discountReason ? ` — ${t.discountReason}` : ""}</span>
          <span className="num">−{formatEGP(t.discount)}</span>
        </div>
      ) : null}
      <div className="grand">
        <span>الإجمالي</span>
        {money(t.grandTotal)}
      </div>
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

// ───────── client variants: the company's own estimate layout (their current PDF/Excel files) ─────────

const ORDINALS = ["أولاً", "ثانياً", "ثالثاً", "رابعاً", "خامساً", "سادساً", "سابعاً", "ثامناً", "تاسعاً", "عاشراً"];
const ordinal = (i: number) => ORDINALS[i] ?? String(i + 1);
/** yyyy-mm-dd → dd/mm/yyyy (as written on their estimates). */
const dmy = (ymd: string) => ymd.split("-").reverse().join("/");
const site = (d: EstimatePdfData) => d.estimate.client?.address || d.estimate.region;

const CLIENT_CSS = `
.est-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin: 4px 0 8px; }
.est-head h1 { font-size: 15pt; }
.est-head .site { font-family: "Alexandria"; color: #6F5735; font-size: 12pt; white-space: nowrap; }
table.est th { background: #1C1A17; color: #F6E6CC; text-align: center; border: 1px solid #3A3631; }
table.est td { border: 1px solid #CBC4B9; }
table.est tr.sec td { background: #E9E0CF; font-family: "Alexandria"; color: #161412; font-weight: 600; }
table.est tr.subtotal td { background: #F1ECE4; font-family: "Alexandria"; color: #161412; }
table.est td.desc { text-align: justify; line-height: 1.55; }
table.est td.c { text-align: center; }
table.est td.note { font-size: 8pt; color: #3A3631; text-align: center; }
.est-foot { margin-top: 12px; border: 1px solid #CBC4B9; border-radius: 10px; padding: 10px 14px; background: #F7F3EC; break-inside: avoid; }
.est-foot dl { margin: 0 0 6px; }
.est-foot dl div { display: flex; gap: 6px; padding: 1px 0; }
.est-foot dt { color: #6E675E; font-weight: 600; }
.est-foot dd { margin: 0; color: #161412; font-weight: 600; }
.est-foot h3 { font-size: 10.5pt; color: #C0392B; margin: 6px 0 2px; }
.est-foot ul { margin: 0; padding-inline-start: 18px; }
.est-foot li { font-weight: 600; font-style: italic; }
.est-foot .company-right { margin: 8px auto 0; padding: 4px 10px; background: #F6E6CC; border: 1px solid #A88A5F; text-align: center; font-weight: 700; width: fit-content; }
`;

function ClientHead({ d }: { d: EstimatePdfData }) {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CLIENT_CSS }} />
      <div className="est-head">
        <h1>
          {d.variant === "client-summary" ? "ملخص مقايسة" : "مقايسة"} {d.estimate.title}
          {d.estimate.client?.name ? ` — ${d.estimate.client.name}` : ""}
        </h1>
        <span className="site">الموقع : {site(d)}</span>
      </div>
    </>
  );
}

function ClientDetailed({ d }: { d: EstimatePdfData }) {
  return (
    <table className="est">
      <thead>
        <tr>
          <th style={{ width: "4%" }}>م</th>
          <th>بيـان الأعمـــال</th>
          <th style={{ width: "6%" }}>الوحدة</th>
          <th style={{ width: "7%" }}>الكمية</th>
          <th style={{ width: "9%" }}>الفئة</th>
          <th style={{ width: "11%" }}>إجمالي</th>
          <th style={{ width: "16%" }}>ملاحظات</th>
        </tr>
      </thead>
      <tbody>
        {d.sections.map((sec, i) => [
          <tr className="sec" key={`s${i}`}>
            <td className="c">{i + 1}</td>
            <td colSpan={6}>
              {ordinal(i)} : {sec.titleAr}
            </td>
          </tr>,
          ...sec.lines.map((l) => (
            <tr key={`s${i}l${l.n}`}>
              <td className="c num">{l.n}</td>
              <td className="desc">{l.description}</td>
              <td className="c">{l.unit}</td>
              <td className="c">{qty(l.qty)}</td>
              <td className="c">{rate(l.unitPrice)}</td>
              <td className="c">{plain(l.lineTotal)}</td>
              <td className="note">{l.note ?? ""}</td>
            </tr>
          )),
          <tr className="subtotal" key={`t${i}`}>
            <td />
            <td colSpan={4}>إجمالي {sec.titleAr}</td>
            <td className="c">{plain(sec.subtotal)}</td>
            <td />
          </tr>,
        ])}
      </tbody>
    </table>
  );
}

function ClientSummary({ d }: { d: EstimatePdfData }) {
  return (
    <table className="est">
      <thead>
        <tr>
          <th style={{ width: "6%" }}>م</th>
          <th>بيـان الأعمـــال</th>
          <th style={{ width: "22%" }}>الإجمالي</th>
          <th style={{ width: "14%" }}>نسبة البند</th>
        </tr>
      </thead>
      <tbody>
        {d.sections.map((sec, i) => (
          <tr key={i}>
            <td className="c num">{i + 1}</td>
            <td>{sec.titleAr}</td>
            <td className="c">{plain(sec.subtotal)}</td>
            <td className="c num">
              {(() => {
                const pct = sharePct(sec.subtotal, d.totals.directCost);
                return pct ? `${pct.toFixed(1)}%` : "—";
              })()}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Their totals wording: الإجمالي العام للبنود → مستحق نسبة الإشراف (when charged) → الإجمالي العام للمقايسة. */
function ClientTotals({ d }: { d: EstimatePdfData }) {
  const t = d.totals;
  const supervision = Number(t.supervisionPct) > 0;
  return (
    <div className="totals">
      <div>
        <span className="muted">الإجمالي العام للبنود</span>
        {money(t.directCost)}
      </div>
      {supervision ? (
        <div>
          <span className="muted">
            مستحق نسبة الإشراف (<span className="num">{t.supervisionPct}%</span>)
          </span>
          {money(t.supervisionAmount)}
        </div>
      ) : null}
      {t.discount !== "0.00" ? (
        <div>
          <span className="muted">خصم{t.discountReason ? ` — ${t.discountReason}` : ""}</span>
          <span className="num">−{formatEGP(t.discount)}</span>
        </div>
      ) : null}
      <div className="grand">
        <span>الإجمالي العام للمقايسة</span>
        {money(t.grandTotal)}
      </div>
    </div>
  );
}

/** Date, client, site, general terms (one per line) and the company's highlighted right to extend or reprice. */
function ClientFooter({ d }: { d: EstimatePdfData }) {
  const terms = (d.termsText ?? "")
    .split(/\n+/)
    .map((x) => x.replace(/^\s*[-–•]\s*/, "").trim())
    .filter(Boolean);
  return (
    <div className="est-foot">
      <dl>
        {d.estimate.number ? (
          <div>
            <dt>رقم المقايسة :</dt>
            <dd className="num">
              {d.estimate.number} · v{d.estimate.versionNo}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>تاريخ تحرير المقايسة :</dt>
          <dd className="num">{dmy(d.estimate.date)}</dd>
        </div>
        <div>
          <dt>اسم العميل :</dt>
          <dd>{d.estimate.client?.name ?? "—"}</dd>
        </div>
        <div>
          <dt>عنوان الموقع :</dt>
          <dd>{site(d)}</dd>
        </div>
        {d.estimate.validUntil ? (
          <div>
            <dt>سارية حتى :</dt>
            <dd className="num">{dmy(d.estimate.validUntil)}</dd>
          </div>
        ) : null}
      </dl>
      {terms.length ? (
        <>
          <h3>اشتراطات عامة :</h3>
          <ul>
            {terms.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      ) : null}
      {d.paymentTerms.length ? (
        <>
          <h3 style={{ color: "#161412" }}>جدول الدفعات :</h3>
          <table>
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
      {d.notes ? (
        <p className="small" style={{ whiteSpace: "pre-line" }}>
          {d.notes}
        </p>
      ) : null}
      {d.footerNote ? <div className="company-right">{d.footerNote}</div> : null}
    </div>
  );
}

export function EstimatePdf({ d }: { d: EstimatePdfData }) {
  const internal = d.variant === "internal-costing";
  const client = d.variant === "client-summary" || d.variant === "client-detailed";
  if (client)
    return (
      <PdfLayout
        title={`${TITLES[d.variant]} ${d.estimate.number ?? ""}`}
        company={d.company}
        draft={d.draft ? "مسودة" : null}
        landscape={d.variant === "client-detailed"}
      >
        <ClientHead d={d} />
        {d.variant === "client-summary" ? <ClientSummary d={d} /> : <ClientDetailed d={d} />}
        <ClientTotals d={d} />
        <ClientFooter d={d} />
      </PdfLayout>
    );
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
