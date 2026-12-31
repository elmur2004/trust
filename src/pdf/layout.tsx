/**
 * Shared branded A4 layout of every PDF but the client's estimate (`templates/estimate-client.tsx`): ink header band with
 * a gold hairline on the first page, its name on the next ones, and "صفحة ١ من ٣" under each (CSS @page margin boxes).
 * Rendered with renderToStaticMarkup.
 */
import type { ReactNode } from "react";
import { formatEGP } from "@/lib/money";
import { fontFaceCss, logoDataUrl } from "./fonts";

export const PDF_CSS = `
@page { size: A4; margin: 21mm 14mm 18mm 14mm;
  @bottom-center { content: "صفحة " counter(page, arabic-indic) " من " counter(pages, arabic-indic);
    font-family: "IBM Plex Sans Arabic"; font-size: 8.5pt; color: #6E675E; }
}
* { box-sizing: border-box; }
html { direction: rtl; }
body { margin: 0; font-family: "IBM Plex Sans Arabic", sans-serif; font-size: 9.5pt; color: #3A3631; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1, h2, h3, .display { font-family: "Alexandria", sans-serif; color: #161412; margin: 0; }
.head { display: flex; align-items: center; justify-content: space-between; background: #0A0908; color: #F6E6CC; padding: 10px 16px; border-radius: 10px; border-bottom: 2px solid #C1A87F; margin-bottom: 14px; }
.head img { height: 34px; }
.head .brand { font-family: "Alexandria"; letter-spacing: .3em; font-size: 13pt; }
.head .sub { font-size: 8pt; color: #C1A87F; }
.meta { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin: 6px 0 14px; }
.meta div { display: flex; gap: 6px; }
.meta dt { color: #6E675E; }
.meta dd { margin: 0; color: #161412; font-weight: 500; }
.num { font-variant-numeric: tabular-nums; direction: ltr; unicode-bidi: isolate; white-space: nowrap; }
table { width: 100%; border-collapse: collapse; margin: 0 0 10px; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { background: #F1ECE4; color: #6E675E; font-weight: 500; text-align: start; padding: 5px 6px; font-size: 8.5pt; }
td { border-bottom: 1px solid #E7E1D7; padding: 4px 6px; vertical-align: top; }
th.n, td.n { text-align: end; }
.section { margin-top: 10px; }
.section h2 { font-size: 11pt; margin: 4px 0; padding-top: 4px; display: flex; justify-content: space-between; break-after: avoid; } /* the padding holds the tall marks a title would leave at the foot of the page before */
tbody, tbody tr:first-child { break-before: avoid; }
.totals { margin-top: 12px; width: 52%; margin-inline-start: auto; border: 1px solid #E7E1D7; border-radius: 10px; padding: 8px 12px; break-inside: avoid; }
.totals div { display: flex; justify-content: space-between; padding: 3px 0; }
.totals .grand { border-top: 1px solid #CBC4B9; margin-top: 4px; padding-top: 6px; font-family: "Alexandria"; font-size: 12pt; color: #161412; }
.muted { color: #6E675E; }
.small { font-size: 8pt; }
.terms { margin-top: 14px; break-inside: avoid; }
.internal { margin: 4px 0 10px; padding: 6px 10px; background: #FBECEA; color: #C0392B; border-radius: 8px; font-weight: 600; }
.watermark { position: fixed; top: 40%; inset-inline: 0; text-align: center; font-family: "Alexandria"; font-size: 90pt; color: #A88A5F; opacity: .13; transform: rotate(-24deg); z-index: -1; }
`;

/** An amount as the screens write it: the figure with its minus in front, then its currency. */
export const Egp = ({ value, minus = false }: { value: string; minus?: boolean }) => (
  <span style={{ whiteSpace: "nowrap" }}>
    <span className="num">
      {minus ? "−" : null}
      {formatEGP(value, { withCurrency: false })}
    </span>
    {"\u00a0"}ج.م
  </span>
);

export interface Company {
  name: string;
  address: string;
  phone: string;
  /** الرقم الضريبي, printed when the company entered one. */
  taxNo?: string;
}

/** Text for a CSS string: a title may hold anything, also what would end the style element. */
export const cssText = (s: string) =>
  `"${s.replace(/[\\"<>\u0000-\u001f]/g, (c) => (c < " " ? " " : `\\${c.charCodeAt(0).toString(16)} `))}"`;

/** The page after the first says which document it belongs to. */
const nextPages = (title: string) => `
@page {
  @top-right { content: "TRUST"; font-family: "Alexandria"; font-size: 9.5pt; letter-spacing: .3em; color: #161412; text-align: right; vertical-align: bottom; padding-bottom: 2mm; margin-bottom: 4mm; border-bottom: .25mm solid #C1A87F; }
  @top-left { content: ${cssText(title)}; font-family: "IBM Plex Sans Arabic"; font-size: 8.5pt; color: #6E675E; text-align: left; vertical-align: bottom; padding-bottom: 2mm; margin-bottom: 4mm; border-bottom: .25mm solid #C1A87F; }
}
@page :first { margin-top: 12mm; @top-right { content: none; border: 0; } @top-left { content: none; border: 0; } }
`;

export function PdfLayout({
  title,
  company,
  draft,
  children,
}: {
  title: string;
  company: Company;
  draft?: string | null;
  children: ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <meta charSet="utf-8" />
        <title>{title}</title>
        <style
          dangerouslySetInnerHTML={{
            __html: fontFaceCss() + PDF_CSS + nextPages(title),
          }}
        />
      </head>
      <body>
        <div className="head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <img src={logoDataUrl()} alt="" />
            <div>
              <div className="brand">TRUST</div>
              <div className="sub">{company.name}</div>
            </div>
          </div>
          <div className="sub" style={{ textAlign: "end" }}>
            <div>{company.address}</div>
            {company.phone ? <div className="num">{company.phone}</div> : null}
            {company.taxNo ? (
              <div>
                الرقم الضريبي: <span className="num">{company.taxNo}</span>
              </div>
            ) : null}
          </div>
        </div>
        {draft ? <div className="watermark">{draft}</div> : null}
        {children}
      </body>
    </html>
  );
}
