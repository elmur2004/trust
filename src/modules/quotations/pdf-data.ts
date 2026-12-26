/** Quotation / invoice PDF data. Sent quotations and issued invoices use their bill-to snapshot. */
import type { db as Db } from "@/lib/db";
import { dateOnly, todayCairo, workDateOf } from "@/lib/time";
import type { DocumentPdfData } from "@/pdf/templates/document";
import { companyInfo } from "@/pdf/company";
import { displayStatus, type DisplayStatus } from "./status";

/** Printed in words and colour on the quotation (the PDF is always Arabic). */
const PDF_STATUS: Record<DisplayStatus, { label: string; color: string }> = {
  DRAFT: { label: "مسودة", color: "#6E675E" },
  SENT: { label: "ساري", color: "#8A6D3B" },
  ACCEPTED: { label: "تمت الموافقة", color: "#2E7D4F" },
  REJECTED: { label: "مرفوض", color: "#C0392B" },
  EXPIRED: { label: "انتهت صلاحيته", color: "#6E675E" },
  INVOICED: { label: "صدرت فاتورة", color: "#2B6CB0" },
  PARTIAL: { label: "مدفوع جزء", color: "#9A6400" },
  PAID: { label: "مدفوع", color: "#2E7D4F" },
  CANCELLED: { label: "ملغي", color: "#6E675E" },
};
const PDF_UNIT = { FIXED: "ثابت", PER_M2: "م²", PER_VISIT: "زيارة" } as const;

export async function buildQuotationPdfData(client: typeof Db, id: string): Promise<DocumentPdfData> {
  const q = await client.quotation.findUniqueOrThrow({
    where: { id },
    include: {
      client: { select: { name: true, phone: true, address: true } },
      lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      invoices: { select: { status: true } },
    },
  });
  const sent = !!q.sentAt;
  const status = displayStatus(q.status, q.invoices);
  return {
    kind: "quotation",
    draft: !sent,
    watermark: status === "CANCELLED" ? PDF_STATUS.CANCELLED.label : null,
    status: PDF_STATUS[status],
    company: await companyInfo(client),
    number: q.number,
    date: q.sentAt ? workDateOf(q.sentAt) : todayCairo(),
    validUntil: q.validUntil ? dateOnly(q.validUntil) : null,
    client: sent
      ? { name: q.billToNameSnapshot ?? "", phone: q.billToPhoneSnapshot, address: q.billToAddressSnapshot }
      : { name: q.client.name, phone: q.client.phone, address: q.client.address },
    lines: q.lines.map((l) => ({
      description: l.description,
      unit: PDF_UNIT[l.basisSnapshot],
      qty: l.qty.toString(),
      unitPrice: l.unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
    })),
    subtotal: q.subtotal.toFixed(2),
    discount: q.discount.toFixed(2),
    total: q.total.toFixed(2),
    terms: q.terms,
  };
}

export async function buildInvoicePdfData(client: typeof Db, id: string): Promise<DocumentPdfData> {
  const i = await client.invoice.findUniqueOrThrow({
    where: { id },
    include: { client: { select: { name: true, phone: true, address: true } }, lines: { orderBy: { id: "asc" } } },
  });
  const issued = i.status !== "DRAFT";
  return {
    kind: "invoice",
    draft: !issued,
    company: await companyInfo(client),
    number: i.number,
    date: i.issueDate ? dateOnly(i.issueDate) : todayCairo(),
    dueDate: i.dueDate ? dateOnly(i.dueDate) : null,
    client: issued
      ? { name: i.billToNameSnapshot ?? "", phone: i.billToPhoneSnapshot, address: i.billToAddressSnapshot }
      : { name: i.client.name, phone: i.client.phone, address: i.client.address },
    lines: i.lines.map((l) => ({
      description: l.description,
      qty: l.qty.toString(),
      unitPrice: l.unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
    })),
    subtotal: i.subtotal.toFixed(2),
    discount: i.discount.toFixed(2),
    total: i.total.toFixed(2),
  };
}
