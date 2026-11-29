---
name: pdf-template
description: How to add or change a branded Arabic PDF template (estimate variants, quotation, invoice, payslip, materials list) rendered by Playwright in the worker. Use for any PDF output.
---

- Templates are React server components rendering static HTML in `src/pdf/templates/<name>.tsx`, with shared `PdfLayout` (TRUST ink header band + gold hairline, logo, footer with page numbers "صفحة X من Y" via CSS `@page` counters, company info).
- Styles: `src/pdf/pdf.css` (A4, 14 mm margins, RTL, embedded fonts from `public/fonts` via `@font-face` with absolute file URLs — never Google CDN in PDFs).
- Data comes from a DTO built by the module (`buildEstimatePdfData(versionId, variant)`); internal variants only through staff permissions. Sent estimate PDFs use snapshot data only.
- Rendering: job `pdf.render` in the worker → `renderToStaticMarkup` → Playwright `page.setContent(html, { waitUntil: "networkidle" })` → `await page.evaluate(() => document.fonts.ready)` → `page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true })`. Store as `MediaAsset(kind=PDF)`; cache by content hash.
- Register the template in `src/pdf/registry.ts` with `{ name, labelAr, roles, buildData }` so the UI template picker lists it.
- Visual regression: render with fixture data and compare a PNG of page 1 (`pnpm test:pdf`).
Existing templates: `estimate-client-summary`, `estimate-client-detailed`, `estimate-internal-costing`, `estimate-materials-list`, `quotation`, `invoice`, `payslip`, `change-order`.
