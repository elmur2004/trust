/** PDF cache keys (no rendering imports: the web app uses this; only the worker imports render.ts). */
import { createHash } from "node:crypto";
import type { db as Db, Tx } from "@/lib/db";
import { buildEstimatePdfData } from "@/modules/estimates/pdf-data";
import type { PdfVariant } from "@/modules/estimates/schema";
import { displayStatus } from "@/modules/quotations/status";
import { companyTag } from "./company";

export const PDF_KINDS = ["estimate", "quotation", "invoice", "payslip"] as const;
export type PdfKind = (typeof PDF_KINDS)[number];

/** The look of the estimate documents: raise it with a change of their templates, so drafts are printed again. */
const DESIGN = 2;

/**
 * Sent versions use their contentHash: the file made when it was sent stays what the client received, whatever the
 * templates look like since. A draft prints live client, company and catalog names, so its key is the hash of
 * everything it would print (any change = a new file).
 */
export async function estimatePdfKey(client: typeof Db | Tx, versionId: string, variant: PdfVariant) {
  const v = await client.estimateVersion.findUnique({
    where: { id: versionId },
    select: { contentHash: true, editRevision: true },
  });
  if (!v) return null;
  const tag = v.contentHash
    ? v.contentHash.slice(0, 16)
    : `draft-r${v.editRevision}-${createHash("sha256")
        .update(JSON.stringify([DESIGN, await buildEstimatePdfData(client, versionId, variant)]))
        .digest("hex")
        .slice(0, 12)}`;
  return `pdf/estimates/${versionId}/${variant}-${tag}${await companyTag(client)}.pdf`;
}

export async function quotationPdfKey(client: typeof Db, id: string) {
  const q = await client.quotation.findUnique({
    where: { id },
    select: { contentHash: true, editRevision: true, status: true, invoices: { select: { status: true } } },
  });
  if (!q) return null;
  const content = q.contentHash ? q.contentHash.slice(0, 16) : `draft-r${q.editRevision}`;
  // the status is printed on it, so a new status is a new file
  const status = displayStatus(q.status, q.invoices).toLowerCase();
  return `pdf/quotations/${id}/${content}-${status}${await companyTag(client)}.pdf`;
}

/** Issued invoices are frozen (key by number); a draft changes with its lines/total. */
export async function invoicePdfKey(client: typeof Db, id: string) {
  const i = await client.invoice.findUnique({
    where: { id },
    select: { number: true, status: true, total: true, dueDate: true },
  });
  if (!i) return null;
  const tag =
    i.status !== "DRAFT" && i.number
      ? i.number
      : `draft-${i.total.toFixed(2)}-${i.dueDate?.toISOString().slice(0, 10) ?? "nodue"}`;
  return `pdf/invoices/${id}/${tag}${await companyTag(client)}.pdf`;
}

/** A payslip changes with its lines until the run locks (a recompute or a dispute adjustment = a new file). */
export async function payslipPdfKey(client: typeof Db, id: string) {
  const p = await client.payslip.findUnique({
    where: { id },
    select: {
      net: true,
      adjustedAfterApproval: true,
      run: { select: { status: true, computeRevision: true } },
      lines: { orderBy: { lineKey: "asc" }, select: { lineKey: true, amount: true, label: true } },
    },
  });
  if (!p) return null;
  const tag = createHash("sha256")
    .update(
      JSON.stringify([
        p.run.status,
        p.run.computeRevision,
        p.net.toFixed(2),
        p.adjustedAfterApproval,
        p.lines.map((l) => [l.lineKey, l.label, l.amount.toFixed(2)]),
      ]),
    )
    .digest("hex")
    .slice(0, 16);
  return `pdf/payslips/${id}/${tag}${await companyTag(client)}.pdf`;
}

export async function pdfKeyFor(client: typeof Db, kind: PdfKind, id: string, variant?: PdfVariant) {
  if (kind === "estimate") return estimatePdfKey(client, id, variant ?? "client-summary");
  if (kind === "quotation") return quotationPdfKey(client, id);
  if (kind === "payslip") return payslipPdfKey(client, id);
  return invoicePdfKey(client, id);
}
