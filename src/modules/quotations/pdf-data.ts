/** Quotation / invoice PDF data. Sent quotations and issued invoices use their bill-to snapshot. */
import type { db as Db } from "@/lib/db";
import { dateOnly, todayCairo, workDateOf } from "@/lib/time";
import type { DocumentPdfData } from "@/pdf/templates/document";
import { getSettings } from "@/modules/settings/service";

async function company(client: typeof Db) {
  const s = await getSettings(client, ["company.name", "company.address", "company.phone"]);
  return { name: s["company.name"], address: s["company.address"], phone: s["company.phone"] };
}

export async function buildQuotationPdfData(client: typeof Db, id: string): Promise<DocumentPdfData> {
  const q = await client.quotation.findUniqueOrThrow({
    where: { id },
    include: {
      client: { select: { name: true, phone: true, address: true } },
      lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
    },
  });
  const sent = !!q.sentAt;
  return {
    kind: "quotation",
    draft: !sent,
    company: await company(client),
    number: q.number,
    date: q.sentAt ? workDateOf(q.sentAt) : todayCairo(),
    validUntil: q.validUntil ? dateOnly(q.validUntil) : null,
    client: sent
      ? { name: q.billToNameSnapshot ?? "", phone: q.billToPhoneSnapshot, address: q.billToAddressSnapshot }
      : { name: q.client.name, phone: q.client.phone, address: q.client.address },
    lines: q.lines.map((l) => ({
      description: l.description,
      qty: l.qty.toString(),
      unitPrice: l.unitPrice.toFixed(4),
      lineTotal: l.lineTotal.toFixed(2),
    })),
    subtotal: q.subtotal.toFixed(2),
    discount: q.discount.toFixed(2),
    discountReason: q.discountReason,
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
    company: await company(client),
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
