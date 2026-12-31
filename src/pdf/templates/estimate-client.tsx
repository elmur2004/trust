/**
 * The client's estimate as a set of architectural sheets: a cover drawn from the rooms that were measured, the
 * estimate at a glance, its sections, and a closing sheet to sign. The office's own columns and wording
 * (م · بيان الأعمال · الوحدة · الكمية · الفئة · إجمالي · ملاحظات, their totals, their terms), and nothing of what it costs them.
 */
import type { ReactNode } from "react";
import { formatEGP, formatQty, formatRate, sharePct } from "@/lib/money";
import type { EstimatePdfData, PdfLine } from "@/modules/estimates/pdf-data";
import { draftMark } from "../draft-mark";
import { fontFaceCss, logoDataUrl } from "../fonts";
import { cssText, Egp } from "../layout";
import { itemText } from "../lead";
import { FloorPlan } from "../plan-drawing";
import { floorsText, type PlanRoom } from "../plan";

const FIRST = ["أولاً", "ثانياً", "ثالثاً", "رابعاً", "خامساً", "سادساً", "سابعاً", "ثامناً", "تاسعاً", "عاشراً"];
const UNITS = ["الحادي", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع"];
const TENS = ["العشرون", "الثلاثون", "الأربعون", "الخمسون", "الستون", "السبعون", "الثمانون", "التسعون"];
/** أولاً … عاشراً، الحادي عشر … التاسع عشر، العشرون، الحادي والعشرون … (sections are counted from 0). */
export function ordinal(i: number) {
  const n = i + 1;
  if (n <= 10) return FIRST[i]!;
  if (n >= 100) return String(n);
  const [tens, unit] = [Math.floor(n / 10), n % 10];
  if (tens === 1) return `${UNITS[unit - 1]} عشر`;
  return unit ? `${UNITS[unit - 1]} و${TENS[tens - 2]}` : TENS[tens - 2]!;
}
/** yyyy-mm-dd → dd/mm/yyyy (as written on their estimates). */
const dmy = (ymd: string) => ymd.split("-").reverse().join("/");
const site = (d: EstimatePdfData) => d.estimate.client?.address || d.estimate.region;

const money = (x: string) => <Egp value={x} />;
const plain = (x: string) => <span className="num">{formatEGP(x, { withCurrency: false })}</span>;
/** A figure to be read from across the table: the piastres and the currency stay small. */
function Big({ value }: { value: string }) {
  const [whole, dec] = formatEGP(value, { withCurrency: false }).split(".");
  return (
    <span className="big">
      <span className="num">
        {whole}
        <i>.{dec}</i>
      </span>
      <small>ج.م</small>
    </span>
  );
}

const STYLE = `
* { box-sizing: border-box; }
html { direction: rtl; }
body { margin: 0; font-family: "IBM Plex Sans Arabic", sans-serif; font-size: 9.4pt; line-height: 1.6; color: #3A3631; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1, h2, h3, .d { font-family: "Alexandria", sans-serif; color: #161412; margin: 0; font-weight: 600; }
p, dl, dd, ul, ol { margin: 0; padding: 0; }
.num { font-variant-numeric: tabular-nums; direction: ltr; unicode-bidi: isolate; white-space: nowrap; display: inline-block; }
.big { font-family: "Alexandria", sans-serif; font-weight: 600; white-space: nowrap; display: inline-flex; align-items: baseline; gap: .28em; }
.big i { font-style: normal; font-size: .52em; opacity: .75; }
.big small { font-size: .4em; font-weight: 500; opacity: .85; }

/* ── cover ── */
.cover { page: bleed; position: relative; width: 297mm; height: 210mm; overflow: hidden; background: #0A0908; color: #F6E6CC; }
.cover svg.grid { position: absolute; inset: 0; width: 297mm; height: 210mm; }
.cover .art { position: absolute; left: 11mm; top: 13mm; }
.cover .art p { position: absolute; left: 13mm; bottom: -5.5mm; font-size: 6.6pt; color: #9A9288; }
.cover .photo { position: absolute; left: 0; top: 0; width: 297mm; height: 210mm; object-fit: cover; }
.cover .veil { position: absolute; inset: 0; background: linear-gradient(to left, #0A0908 30%, rgba(10,9,8,.86) 44%, rgba(10,9,8,.12) 74%, rgba(10,9,8,0)), linear-gradient(to top, rgba(10,9,8,.94) 9%, rgba(10,9,8,.72) 17%, rgba(10,9,8,0) 34%); }
.cover .brand { position: absolute; right: 14mm; top: 14mm; display: flex; align-items: center; gap: 4.5mm; }
.cover .brand img { height: 19mm; }
.cover .brand b { display: block; font-family: "Alexandria"; font-weight: 600; font-size: 17pt; letter-spacing: .34em; line-height: 1.2; }
.cover .brand span { font-size: 8.4pt; color: #C1A87F; }
.cover .title { position: absolute; right: 14mm; top: 66mm; width: 104mm; }
.cover .title .eyebrow { display: flex; align-items: center; gap: 4mm; font-family: "Alexandria"; font-weight: 500; font-size: 11.5pt; color: #C1A87F; margin-bottom: 5mm; }
.cover .title .eyebrow svg { flex: 1; height: 3.4mm; }
.cover h1 { color: #F6E6CC; line-height: 1.38; font-weight: 600; text-wrap: balance; }
.cover .for { margin-top: 6mm; font-size: 12pt; color: #D9C197; }
.cover .stamp { display: inline-block; margin-top: 8mm; border: .5mm solid #D9826F; color: #E8A091; border-radius: 1.4mm; padding: .8mm 4mm; font-family: "Alexandria"; font-size: 11pt; transform: rotate(-3deg); }
.plate { position: absolute; right: 14mm; left: 14mm; bottom: 11mm; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, auto); border: .25mm solid #6F5735; }
.plate div { padding: 2.6mm 4mm 2.8mm; border-inline-start: .25mm solid #6F5735; min-width: 0; }
.plate div:first-child { border-inline-start: 0; }
.plate dt { font-size: 6.8pt; color: #C1A87F; line-height: 1.5; }
.plate dd { font-size: 9.6pt; font-weight: 500; color: #F6E6CC; line-height: 1.45; }

/* ── sheets ── */
.sheet { page: sheet; break-before: page; }
.tint { page: tint; }
/* the space above keeps the tall marks of a two-line title from printing at the foot of the page before */
.axis { display: flex; align-items: center; gap: 3.6mm; padding-top: .9mm; break-inside: avoid; break-after: avoid; }
.axis .bub { flex: none; width: 10mm; height: 10mm; border: .35mm solid #A88A5F; border-radius: 50%; display: grid; place-items: center; font-family: "Alexandria"; font-weight: 600; font-size: 10.5pt; color: #161412; }
.axis .line { flex: 1; height: 0; border-top: .25mm dashed #C1A87F; }
.axis h2 { font-size: 13.5pt; line-height: 1.4; }
.axis h2 em { font-style: normal; font-weight: 400; color: #8D6F46; }
.lead { color: #6E675E; font-size: 9pt; }

/* ── at a glance ── */
.glance { display: grid; grid-template-columns: 92mm minmax(0, 1fr); gap: 6mm; margin-top: 5mm; align-items: stretch; }
.glance.wide { display: block; }
.wide .side { flex-direction: row; gap: 4mm; margin-bottom: 4mm; }
.wide .hero { flex-direction: row; align-items: center; gap: 10mm; padding-block: 4mm; }
.wide .hero .rows { flex: 1; }
.wide .hero .big { margin: 0; }
.wide .facts { grid-template-columns: repeat(2, 33mm); margin-top: 0; }
.wide .fact dd { font-size: 10.6pt; }
.card { background: #fff; border-radius: 4.5mm; padding: 5mm 6mm; border: .2mm solid #E7E1D7; }
.card h3 { font-size: 10pt; margin-bottom: 3mm; }
.hero { background: #0A0908; color: #F6E6CC; border-radius: 4.5mm; padding: 6.5mm 7mm; position: relative; overflow: hidden; }
.side { display: flex; flex-direction: column; }
.hero { flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 4mm; }
.hero > * { position: relative; }
.hero svg.grid { position: absolute; top: 0; right: 0; width: 297mm; height: 210mm; }
.hero .cap { font-size: 9pt; color: #C1A87F; display: flex; align-items: center; gap: 3mm; }
.hero .cap svg { flex: 1; height: 2.8mm; }
.hero .big { font-size: 27pt; color: #F6E6CC; line-height: 1.35; margin: 1mm 0 3mm; }
.rows div { display: flex; justify-content: space-between; gap: 4mm; padding: 1.5mm 0; border-top: .2mm solid rgba(193,168,127,.28); font-size: 8.8pt; }
.rows dt { color: #C9BFAF; }
.rows dd { color: #F6E6CC; }
.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin-top: 4mm; }
.fact { background: #fff; border-radius: 3.6mm; border: .2mm solid #E7E1D7; padding: 2.8mm 4mm; }
.fact:last-child:nth-child(odd) { grid-column: 1 / -1; }
.fact dt { font-size: 7.6pt; color: #6E675E; }
.fact dd { font-family: "Alexandria"; font-weight: 600; font-size: 12.5pt; color: #161412; line-height: 1.5; }
.fact dd small { font-size: 8pt; font-weight: 400; color: #6E675E; }
.bars { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); column-gap: 9mm; }
.bar { display: grid; grid-template-columns: 6mm minmax(0, 1.15fr) minmax(0, 1fr) 11mm 24mm; align-items: center; gap: 2.4mm; font-size: 8.4pt; }
.wide .bar { grid-template-columns: 6mm minmax(0, 1.8fr) minmax(0, 1fr) 11mm 21mm; }
.bar .n { font-family: "Alexandria"; font-size: 7pt; color: #8D6F46; text-align: center; }
.bar .t { color: #161412; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar .track { height: 2.5mm; }
.bar .fill { display: block; height: 100%; min-width: .5mm; background: #161412; border-radius: 0 0 0 0; border-end-end-radius: 1.2mm; border-start-end-radius: 1.2mm; }
.bar .p { text-align: end; color: #6E675E; }
.bar .a { text-align: end; color: #161412; font-weight: 500; }
.pay { margin-top: 5mm; break-inside: avoid; }
.pay h3 { font-size: 10pt; margin-bottom: 3.4mm; }
.payline { display: flex; }
.payline > div { flex: 1 1 0; position: relative; padding-top: 5mm; }
.payline svg { position: absolute; top: 0; inset-inline: 0; width: 100%; height: 3.6mm; }
.payline .pc { font-family: "Alexandria"; font-weight: 600; font-size: 13pt; color: #161412; line-height: 1.3; padding-inline: 2mm; }
.payline .pt { font-size: 8.4pt; color: #3A3631; line-height: 1.45; padding-inline: 2mm; }
.payline .pa { font-size: 8.8pt; font-weight: 600; color: #6F5735; padding-inline: 2mm; }

/* ── sections ── */
.sec { margin-top: 7mm; }
.sec:first-child { margin-top: 0; }
.sec .axis .sum { font-size: 11pt; }
.sec .axis .sum .big { font-size: 11.5pt; color: #161412; }
.sec .axis .sum .big i { font-size: .62em; }
.sec .axis .sum .big small { font-size: .62em; }
.shots { display: flex; gap: 3mm; margin: 3mm 0 1mm; break-after: avoid; break-inside: avoid; }
.shots figure { margin: 0; flex: 1 1 0; min-width: 0; max-width: 88mm; }
.shots img { display: block; width: 100%; height: 42mm; object-fit: cover; border-radius: 2.6mm; }
.shots figcaption { font-size: 7.4pt; color: #6E675E; margin-top: 1mm; }
table { width: 100%; border-collapse: collapse; margin-top: 2.6mm; table-layout: fixed; }
thead { display: table-header-group; }
th { font-weight: 500; font-size: 7.8pt; color: #6F5735; text-align: center; padding: 1.4mm 2mm; border-bottom: .35mm solid #161412; }
th.i { text-align: start; }
th.i span { color: #9A9288; font-weight: 400; }
tbody { break-before: avoid; }
tr { break-inside: avoid; }
td { padding: 2.2mm 2mm; border-bottom: .2mm solid #E7E1D7; vertical-align: top; text-align: center; }
td.k { font-family: "Alexandria"; font-size: 8pt; color: #8D6F46; padding-top: 2.6mm; }
td.i { text-align: start; line-height: 1.62; }
td.i b { font-weight: 600; color: #161412; }
td.i small { display: inline-block; font-size: 7.2pt; color: #6F5735; background: #F5EBD8; border-radius: 1mm; padding: 0 1.6mm; margin-inline-end: 1.4mm; line-height: 1.7; }
td.m, th.m { text-align: right; padding-inline-start: 4mm; }
td.t { color: #161412; font-weight: 600; }
td.o { font-size: 7.8pt; line-height: 1.5; color: #6E675E; text-align: start; }
tr.first { break-before: avoid; }
tr.end td { border-bottom: 0; background: #F7F3EC; padding-block: 2mm; font-family: "Alexandria"; font-weight: 600; color: #161412; font-size: 9.2pt; }
tr.end td:first-child { border-start-start-radius: 0; border-end-start-radius: 2.4mm; }
tr.end td:last-child { border-end-end-radius: 2.4mm; }
tr.end td.l { text-align: start; }
tr.end { break-before: avoid; }

/* ── closing ── */
/* follows the last section when the page still has room for all of it */
.fin { page: sheet; break-inside: avoid; margin-top: 10mm; }
.tint + .fin { margin-top: 0; }
.close { display: grid; grid-template-columns: minmax(0, 1fr) 108mm; gap: 9mm; margin-top: 5mm; }
.sumup { background: #0A0908; color: #F6E6CC; border-radius: 4.5mm; padding: 6mm 7mm; break-inside: avoid; }
.sumup .grand { border-top: .3mm solid #C1A87F; margin-top: 1.4mm; padding-top: 3.4mm; }
.sumup .grand .cap { font-size: 9.2pt; color: #C1A87F; }
.sumup .grand .big { font-size: 25pt; color: #F6E6CC; line-height: 1.4; }
.beside { margin-top: 3.4mm; border: .25mm solid #C1A87F; border-radius: 4.5mm; padding: 3.4mm 6mm; }
.beside .rows div { border-top-color: #E7E1D7; }
.beside .rows div:first-child { border-top: 0; }
.beside .rows dt { color: #6E675E; }
.beside .rows dd { color: #161412; font-weight: 600; }
.terms h3 { font-size: 10.5pt; margin-bottom: 2.4mm; }
.terms li { list-style: none; position: relative; padding-inline-start: 5mm; margin-bottom: 1.5mm; font-size: 9pt; line-height: 1.6; }
.terms li::before { content: ""; position: absolute; inset-inline-start: 0; top: 2.5mm; width: 2.6mm; height: 0; border-top: .35mm solid #A88A5F; }
.terms .note { white-space: pre-line; font-size: 8.8pt; color: #6E675E; margin-top: 3mm; }
.fnote { margin-top: 5mm; background: #F6E6CC; border-inline-start: 1mm solid #A88A5F; border-radius: 1.4mm; padding: 2.6mm 5mm; font-weight: 600; color: #161412; font-size: 9pt; break-inside: avoid; }
.beside h3 { font-size: 9.6pt; margin-bottom: 1mm; }
.ids { display: flex; flex-wrap: wrap; gap: .6mm 9mm; margin-top: 2.6mm; break-inside: avoid; }
.ids div { display: flex; gap: 2mm; font-size: 9pt; }
.ids dt { color: #6E675E; }
.ids dd { color: #161412; font-weight: 600; }
.sign { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; margin-top: 6mm; break-inside: avoid; }
.sign div { border: .25mm solid #CBC4B9; border-radius: 3mm; padding: 3.6mm 5mm 4.4mm; }
.sign h3 { font-size: 9pt; margin-bottom: 4mm; }
.sign p { display: flex; align-items: end; gap: 2.4mm; font-size: 8.2pt; color: #6E675E; margin-top: 5.6mm; }
.sign p::after { content: ""; flex: 1; border-bottom: .2mm dotted #9A9288; }
`;

/** Page furniture lives in the page margins, so it is on every sheet whatever the length of the sections. */
function pageCss(d: EstimatePdfData) {
  const e = d.estimate;
  const name = `مقايسة ${e.title}${e.client?.name ? ` — ${e.client.name}` : ""}`;
  const number = e.number ? `${e.number} · v${e.versionNo}` : "";
  const contact = [
    d.company.name,
    d.company.address,
    d.company.phone,
    d.company.taxNo && `الرقم الضريبي ${d.company.taxNo}`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const top = `vertical-align: bottom; padding-bottom: 2.4mm; margin-bottom: 5mm; border-bottom: .25mm solid #C1A87F;`;
  const bottom = `vertical-align: top; padding-top: 2.6mm; margin-top: 2.4mm; border-top: .25mm solid #E7E1D7; font-size: 7.4pt; color: #6E675E; font-family: "IBM Plex Sans Arabic";`;
  const mark = d.draft
    ? `background-image: ${draftMark(297, 210)}; background-size: 297mm 210mm; background-repeat: no-repeat;`
    : "";
  const boxes = `size: A4 landscape; margin: 24mm 13mm 16mm 13mm;
  @top-right { content: "TRUST"; font-family: "Alexandria"; font-weight: 600; font-size: 10pt; letter-spacing: .3em; color: #161412; width: 34mm; text-align: right; ${top} }
  @top-center { content: ${cssText(name.length > 95 ? `${name.slice(0, 94)}…` : name)}; font-family: "IBM Plex Sans Arabic"; font-size: 8.4pt; color: #6E675E; ${top} }
  @top-left { content: ${cssText(d.draft ? "مسودة" : number)}; font-family: "Alexandria"; font-weight: 500; font-size: 8.4pt; color: ${d.draft ? "#C0392B" : "#6F5735"}; width: 34mm; text-align: left; ${top} }
  @bottom-right { content: ${cssText(contact)}; width: 231mm; text-align: right; ${bottom} }
  @bottom-left { content: "صفحة " counter(page, arabic-indic) " من " counter(pages, arabic-indic); width: 40mm; text-align: left; ${bottom} color: #161412; font-weight: 600; }`;
  return `
@page bleed { size: A4 landscape; margin: 0; background: #0A0908; }
@page sheet { ${boxes} background-color: #FFFFFF; ${mark} }
@page tint { ${boxes} background-color: #F6F3ED; ${mark} }
`;
}

function Grid() {
  const lines = (step: number) =>
    [
      ...Array.from({ length: Math.floor(297 / step) }, (_, i) => `M${(i + 1) * step} 0V210`),
      ...Array.from({ length: Math.floor(210 / step) }, (_, i) => `M0 ${(i + 1) * step}H297`),
    ].join("");
  return (
    <svg className="grid" viewBox="0 0 297 210" fill="none" stroke="#C1A87F" aria-hidden>
      <path d={lines(6)} strokeWidth={0.07} opacity={0.13} />
      <path d={lines(30)} strokeWidth={0.1} opacity={0.2} />
    </svg>
  );
}

/** A dimension line stretched over its box, with the ticks of a drawing. */
const Ticks = ({ color = "#A88A5F" }: { color?: string }) => (
  <svg viewBox="0 0 100 10" preserveAspectRatio="none" fill="none" stroke={color} aria-hidden>
    <path d="M0 5H100" strokeWidth={0.35} vectorEffect="non-scaling-stroke" style={{ strokeWidth: ".3mm" }} />
    <path d="M0 0V10M100 0V10" vectorEffect="non-scaling-stroke" style={{ strokeWidth: ".3mm" }} />
  </svg>
);

/** With no rooms measured the cover still gets a plan, without a word on it. */
const SAMPLE: PlanRoom[] = [
  ["RECEPTION", 34],
  ["BEDROOM", 22],
  ["BEDROOM", 17],
  ["BEDROOM", 15],
  ["KITCHEN", 13],
  ["CORRIDOR", 9],
  ["BATHROOM", 7],
  ["BATHROOM", 6],
  ["BALCONY", 9],
].map(([kind, area]) => ({ name: "", kind: String(kind), area: Number(area) }));

function Cover({ d }: { d: EstimatePdfData }) {
  const e = d.estimate;
  const size = e.title.length > 80 ? 17 : e.title.length > 46 ? 21 : e.title.length > 26 ? 26 : 32;
  const levels = d.plan.length ? d.plan : null;
  const cells: [string, ReactNode][] = [
    ...(e.client ? ([["العميل", e.client.name]] as [string, ReactNode][]) : []),
    ["الموقع", site(d)],
    ...(e.areaM2
      ? ([
          [
            "المساحة",
            <span key="a">
              <span className="num">{formatQty(e.areaM2)}</span> م²
            </span>,
          ],
        ] as [string, ReactNode][])
      : []),
    [
      "تاريخ التحرير",
      <span key="d" className="num">
        {dmy(e.date)}
      </span>,
    ],
    ...(e.validUntil
      ? ([
          [
            "سارية حتى",
            <span key="v" className="num">
              {dmy(e.validUntil)}
            </span>,
          ],
        ] as [string, ReactNode][])
      : []),
    ...(e.number
      ? ([
          [
            "رقم المقايسة",
            <span key="n" className="num">
              {e.number} · v{e.versionNo}
            </span>,
          ],
        ] as [string, ReactNode][])
      : []),
  ];
  return (
    <section className="cover">
      {d.cover ? (
        <>
          <img className="photo" src={d.cover} alt="" />
          <div className="veil" />
        </>
      ) : (
        <>
          <Grid />
          <div className="art">
            <CoverPlan levels={levels} />
            {levels ? <p>رسم توضيحي لتوزيع المساحات، وليس مسقطاً تنفيذياً</p> : null}
          </div>
        </>
      )}
      <div className="brand">
        <img src={logoDataUrl()} alt="" />
        <div>
          <b>TRUST</b>
          <span>{d.company.name.replace(/^\s*TRUST\s*/i, "")}</span>
        </div>
      </div>
      <div className="title">
        <p className="eyebrow">
          {d.variant === "client-summary" ? "ملخص مقايسة" : "مقايسة"}
          <Ticks color="#C1A87F" />
        </p>
        <h1 style={{ fontSize: `${size}pt` }}>{e.title}</h1>
        {e.client ? <p className="for">مقدَّمة إلى {e.client.name}</p> : null}
        {d.draft ? <span className="stamp">مسودة</span> : null}
      </div>
      <dl className="plate">
        {cells.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function CoverPlan({ levels }: { levels: EstimatePdfData["plan"] | null }) {
  const W = 160;
  const H = 152;
  const area = (n: number) => `${formatQty(String(n))} م²`;
  if (!levels) return <FloorPlan rooms={SAMPLE} width={W} height={H} labels={false} areaText={area} />;
  const shown = levels.slice(0, 4);
  const cols = shown.length > 1 ? 2 : 1;
  const rows = Math.ceil(shown.length / cols);
  const said = (l: (typeof shown)[number]) => {
    const each = area(Number(l.total));
    return [l.name, ...(l.times > 1 ? [floorsText(l.times), `${each} للدور`] : [each])].filter(Boolean).join(" · ");
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, ${W / cols}mm)`, direction: "rtl" }}>
      {shown.map((l, i) => (
        <FloorPlan key={i} rooms={l.rooms} width={W / cols} height={H / rows} areaText={area} caption={said(l)} />
      ))}
    </div>
  );
}

function Glance({ d }: { d: EstimatePdfData }) {
  const t = d.totals;
  const e = d.estimate;
  const lines = d.sections.reduce((a, s) => a + s.lines.length, 0);
  const shares = d.sections.map((s, i) => ({
    i,
    title: s.titleAr,
    subtotal: s.subtotal,
    pct: Number(sharePct(s.subtotal, t.directCost)?.toFixed(1) ?? 0),
  }));
  const most = Math.max(...shares.map((s) => s.pct), 1);
  const wide = shares.length > 19;
  const rows = Math.ceil(shares.length / (wide ? 2 : 1));
  // more payments than a line across the page can carry are read in the closing sheet's table
  const timeline = !wide && d.paymentTerms.length > 0 && d.paymentTerms.length <= 6;
  const gap = wide
    ? Math.max(4.9, Math.min(8.4, 96 / rows))
    : Math.max(4.9, Math.min(13, (timeline ? 100 : 124) / rows));
  return (
    <section className="sheet tint">
      <div className="axis">
        <h2>المقايسة في لمحة</h2>
        <span className="line" />
      </div>
      <div className={wide ? "glance wide" : "glance"}>
        <div className="side">
          <div className="hero">
            <Grid />
            <div>
              <p className="cap">
                الإجمالي العام للمقايسة
                {wide ? null : <Ticks color="#6F5735" />}
              </p>
              <Big value={t.grandTotal} />
            </div>
            <TotalRows d={d} />
          </div>
          <dl className="facts">
            {e.areaM2 ? (
              <div className="fact">
                <dt>المساحة</dt>
                <dd>
                  <span className="num">{formatQty(e.areaM2)}</span> <small>م²</small>
                </dd>
              </div>
            ) : null}
            <div className="fact">
              <dt>أقسام الأعمال</dt>
              <dd className="num">{d.sections.length}</dd>
            </div>
            <div className="fact">
              <dt>عدد البنود</dt>
              <dd className="num">{lines}</dd>
            </div>
            {e.validUntil ? (
              <div className="fact">
                <dt>سارية حتى</dt>
                <dd className="num">{dmy(e.validUntil)}</dd>
              </div>
            ) : null}
          </dl>
        </div>
        <div className="card">
          <h3>نصيب كل قسم من إجمالي البنود</h3>
          <div className="bars" style={{ gridTemplateRows: `repeat(${rows}, ${gap}mm)` }}>
            {shares.map((s) => (
              <div className="bar" key={s.i}>
                <span className="n">{s.i + 1}</span>
                <span className="t">{s.title}</span>
                <span className="track">
                  <span className="fill" style={{ width: `${(s.pct / most) * 100}%` }} />
                </span>
                <span className="p num">{s.pct.toFixed(1)}%</span>
                <span className="a">{plain(s.subtotal)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {timeline ? <Payments d={d} /> : null}
    </section>
  );
}

function Payments({ d }: { d: EstimatePdfData }) {
  return (
    <div className="pay">
      <h3>جدول الدفعات</h3>
      <div className="payline">
        {d.paymentTerms.map((p, i) => (
          // as long as its share, never shorter than its amount
          <div key={i} style={{ flexGrow: Number(p.percent), minWidth: `${p.amount.length * 1.9 + 14}mm` }}>
            <Ticks />
            <p className="pc num">{p.percent}%</p>
            <p className="pt">{p.label}</p>
            <p className="pa">{money(p.amount)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Their wording: الإجمالي العام للبنود → مستحق نسبة الإشراف (when charged) → الإجمالي العام للمقايسة. */
function TotalRows({ d }: { d: EstimatePdfData }) {
  const t = d.totals;
  return (
    <dl className="rows">
      <div>
        <dt>الإجمالي العام للبنود</dt>
        <dd>{money(t.directCost)}</dd>
      </div>
      {Number(t.supervisionPct) > 0 ? (
        <div>
          <dt>
            مستحق نسبة الإشراف (<span className="num">{t.supervisionPct}%</span>
            {t.clientMaterials?.supervised ? " على البنود وخامات العميل" : ""})
          </dt>
          <dd>{money(t.supervisionAmount)}</dd>
        </div>
      ) : null}
      {t.discount !== "0.00" ? (
        <div>
          <dt>خصم{t.discountReason ? ` — ${t.discountReason}` : ""}</dt>
          <dd>
            <Egp value={t.discount} minus />
          </dd>
        </div>
      ) : null}
      {t.taxAmount !== "0.00" ? (
        <div>
          <dt>ضريبة القيمة المضافة</dt>
          <dd>{money(t.taxAmount)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function Line({ l, first, notes }: { l: PdfLine; first: boolean; notes: boolean }) {
  const x = itemText(l.description);
  return (
    <tr className={first ? "first" : undefined}>
      <td className="k num" style={{ display: "table-cell" }}>
        {l.n}
      </td>
      <td className="i">
        {x.basis ? <small>{x.basis}</small> : null}
        {x.basis ? " " : null}
        <b>{x.lead}</b>
        {x.rest ? ` ${x.rest}` : null}
      </td>
      <td>{l.unit}</td>
      <td>
        <span className="num">{formatQty(l.qty)}</span>
      </td>
      <td className="m">
        <span className="num">{formatRate(l.unitPrice)}</span>
      </td>
      <td className="m t">{plain(l.lineTotal)}</td>
      {notes ? <td className="o">{l.note ?? ""}</td> : null}
    </tr>
  );
}

function Sections({ d }: { d: EstimatePdfData }) {
  const notes = d.sections.some((s) => s.lines.some((l) => l.note));
  return (
    <div className="sheet">
      {d.sections.map((s, i) => (
        <section className="sec" key={i}>
          <div className="axis">
            <span className="bub num">{i + 1}</span>
            <h2>
              <em>{ordinal(i)} : </em>
              {s.titleAr}
            </h2>
            <span className="line" />
            <span className="sum">
              <Big value={s.subtotal} />
            </span>
          </div>
          {s.photos.length ? (
            <div className="shots">
              {s.photos.map((p, k) => (
                <figure key={k}>
                  <img src={p.src} alt="" />
                  {p.caption ? <figcaption>{p.caption}</figcaption> : null}
                </figure>
              ))}
            </div>
          ) : null}
          <table>
            <colgroup>
              <col style={{ width: "9mm" }} />
              <col />
              <col style={{ width: "15mm" }} />
              <col style={{ width: "19mm" }} />
              <col style={{ width: "24mm" }} />
              <col style={{ width: "29mm" }} />
              {notes ? <col style={{ width: "42mm" }} /> : null}
            </colgroup>
            <thead>
              <tr>
                <th>م</th>
                <th className="i">
                  بيـان الأعمـــال <span>· {s.titleAr}</span>
                </th>
                <th>الوحدة</th>
                <th>الكمية</th>
                <th className="m">الفئة</th>
                <th className="m">إجمالي</th>
                {notes ? <th>ملاحظات</th> : null}
              </tr>
            </thead>
            <tbody>
              {s.lines.map((l, k) => (
                <Line key={l.n} l={l} first={k === 0} notes={notes} />
              ))}
              <tr className="end">
                <td />
                <td className="l" colSpan={4}>
                  إجمالي {s.titleAr}
                </td>
                <td className="m">{plain(s.subtotal)}</td>
                {notes ? <td /> : null}
              </tr>
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

/** Totals, the general terms, the company's right to extend or reprice, and where to sign. */
function Closing({ d }: { d: EstimatePdfData }) {
  const t = d.totals;
  const e = d.estimate;
  const terms = (d.termsText ?? "")
    .split(/\n+/)
    .map((x) => x.replace(/^\s*[-–•]\s*/, "").trim())
    .filter(Boolean);
  return (
    <section className="fin">
      <div className="axis">
        <h2>إجمالي المقايسة والاشتراطات</h2>
        <span className="line" />
      </div>
      <dl className="ids">
        {e.number ? (
          <div>
            <dt>رقم المقايسة :</dt>
            <dd className="num">
              {e.number} · v{e.versionNo}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>تاريخ تحرير المقايسة :</dt>
          <dd className="num">{dmy(e.date)}</dd>
        </div>
        <div>
          <dt>اسم العميل :</dt>
          <dd>{e.client?.name ?? "—"}</dd>
        </div>
        <div>
          <dt>عنوان الموقع :</dt>
          <dd>{site(d)}</dd>
        </div>
      </dl>
      <div className="close">
        <div className="terms">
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
          {d.notes ? <p className="note">{d.notes}</p> : null}
          {d.footerNote ? <div className="fnote">{d.footerNote}</div> : null}
          <div className="sign">
            {["اعتماد العميل", "عن الشركة"].map((who) => (
              <div key={who}>
                <h3>{who}</h3>
                <p>الاسم</p>
                <p>التوقيع</p>
                <p>التاريخ</p>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="sumup">
            <TotalRows d={d} />
            <div className="grand">
              <p className="cap">الإجمالي العام للمقايسة</p>
              <Big value={t.grandTotal} />
            </div>
          </div>
          {t.clientMaterials ? (
            <div className="beside">
              <dl className="rows">
                <div>
                  <dt>خامات يشتريها العميل بنفسه (خارج المقايسة)</dt>
                  <dd>{money(t.clientMaterials.total)}</dd>
                </div>
                <div>
                  <dt>إجمالي تكلفة التشطيب على العميل</dt>
                  <dd>{money(t.clientMaterials.finishingCost)}</dd>
                </div>
              </dl>
            </div>
          ) : null}
          {d.paymentTerms.length ? (
            <div className="beside">
              <h3>جدول الدفعات</h3>
              <dl className="rows">
                {d.paymentTerms.map((p, i) => (
                  <div key={i}>
                    <dt>
                      <span className="num">{p.percent}%</span> {p.label}
                    </dt>
                    <dd>{money(p.amount)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function ClientEstimatePdf({ d, title }: { d: EstimatePdfData; title: string }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <meta charSet="utf-8" />
        <title>{title}</title>
        <style dangerouslySetInnerHTML={{ __html: fontFaceCss() + STYLE + pageCss(d) }} />
      </head>
      <body>
        <Cover d={d} />
        <Glance d={d} />
        {d.variant === "client-detailed" ? <Sections d={d} /> : null}
        <Closing d={d} />
      </body>
    </html>
  );
}
