import { db } from "@/lib/db";
import { PDF_VARIANTS, type PdfVariant } from "@/modules/estimates/schema";
import { renderDocumentPdf, renderPayslipPdf, renderEstimatePdf } from "@/pdf/service";
import type { Handler } from "../registry";

/** pdf.render: { kind: estimate|quotation|invoice, id, variant?, requestedById } → MediaAsset (idempotent by storage key). */
export const pdfRender: Handler<"pdf.render"> = async (jobs) => {
  for (const job of jobs) {
    const { kind, id, variant, requestedById } = job.data;
    if (!requestedById) {
      console.warn("[pdf.render] ignored job without requester", job.id);
      continue;
    }
    if (kind === "estimate" && PDF_VARIANTS.includes(variant as PdfVariant))
      await renderEstimatePdf(db, { versionId: id, variant: variant as PdfVariant, requestedById });
    else if (kind === "quotation" || kind === "invoice") await renderDocumentPdf(db, { kind, id, requestedById });
    else if (kind === "payslip") await renderPayslipPdf(db, { id, requestedById });
    else console.warn("[pdf.render] ignored job", job.id, job.data);
  }
};
