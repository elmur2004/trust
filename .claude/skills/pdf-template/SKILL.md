---
name: pdf-template
description: How to add or change a branded Arabic PDF template (estimate variants, quotation, invoice, payslip, materials list) rendered by Playwright in the worker. Use for any PDF output.
---

- Templates are React components rendering static HTML in `src/pdf/templates/`: `document.tsx` (quotation, invoice), `payslip.tsx`, `estimate.tsx` (internal costing, materials list) and `estimate-client.tsx` (the client's summary and detailed estimate, landscape A4).
- `src/pdf/layout.tsx` is the shared layout: styles, ink header band with a gold hairline, company info, "صفحة ١ من ٣" and the document's name on the next pages from CSS `@page` margin boxes. The client's estimate has its own sheets and named pages (`bleed`, `sheet`, `tint`).
- Fonts come from `public/fonts` and are inlined by `src/pdf/fonts.ts`; never a CDN in a PDF, and one file per weight: a variable font, or text with a stroke, is embedded as one drawing per letter (Type 3) and the file grows four times. Pictures are inlined as JPEG (`src/pdf/photos.ts`): a PDF unpacks WebP and grows ten times.
- Data comes from a DTO built by the module (`buildEstimatePdfData(client, versionId, variant)`); client variants must not hold cost, labour, contractor or margin at all, and the tests look for them. Sent estimate PDFs use snapshot rows only.
- Flow: route `/api/pdf/<kind>/<id>` checks the permission and serves or enqueues → job `pdf.render` in the worker → `src/pdf/service.ts` builds, renders (`render.ts`) and stores a `MediaAsset(kind=PDF)` under the key of `src/pdf/keys.ts`. The web app never renders and never imports `render.ts`.
- The key says what makes a new file. A frozen document (sent estimate, issued invoice) keeps the file it was sent with; for estimate drafts raise `DESIGN` in `keys.ts` when their templates change.
- A new kind: add it to `PDF_KINDS`, its key, its builder in `service.ts`, its permission in the route.
- Money through `Egp` (`layout.tsx`) or `formatEGP`; figures in a `.num` span (Latin digits, left to right, never broken).
- Things Chromium does when printing: `position: fixed` drifts when pages have different margins (use the page's background or margin boxes); running elements do not work; the marks of a title that starts a page are printed at the foot of the page before unless the title has some padding on top; rows need `break-inside: avoid` and titles `break-after: avoid`.
- Tests: `pnpm test:pdf` renders every variant and reads the text back. Then look at the pages: a long table, a long name, no client, a draft, many sections, one short section.
