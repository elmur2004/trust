/**
 * Portal DTOs: explicit whitelists, never object spread (CLAUDE.md "Authz in depth"). Anything not listed here
 * — costs, labour, contractors, margins, supervision %, internal notes, GPS fences — never reaches a client.
 */
import { D, invoiceOpenAmount, round2, sum } from "@/lib/money";
import type { ProjectStatus } from "@/modules/projects/status";
import { displayStatus, type DisplayStatus } from "@/modules/quotations/status";

export interface PortalProjectDTO {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  startDate: string | null;
  plannedEndDate: string | null;
  handedOverAt: string | null;
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function toPortalProject(p: {
  id: string;
  code: string;
  name: string;
  status: PortalProjectDTO["status"];
  startDate?: Date | null;
  plannedEndDate?: Date | null;
  handedOverAt?: Date | null;
}): PortalProjectDTO {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    status: p.status,
    startDate: day(p.startDate),
    plannedEndDate: day(p.plannedEndDate),
    handedOverAt: p.handedOverAt ? p.handedOverAt.toISOString() : null,
  };
}

// ───────── phase 6: gallery and "النهارده حصل إيه" ─────────

/** One approved photo: files only through /api/media/:id (watermarked for clients). */
export interface PortalPhotoDTO {
  id: string;
  takenOn: string | null;
  caption: string | null;
  /** The section (بند) of the estimate the photo shows, by its name. */
  section: string | null;
}

type SectionSource = {
  estimateSection?: { titleAr: string } | null;
  task?: { estimateLine: { section: { titleAr: string } } | null } | null;
};

/** The manager's choice wins over the section of the task the photo proves. */
export const photoSection = (m: SectionSource): string | null =>
  m.estimateSection?.titleAr ?? m.task?.estimateLine?.section.titleAr ?? null;

export function toPortalPhoto(
  m: SectionSource & {
    id: string;
    takenAt: Date | null;
    publication?: { caption: string | null } | null; // the words written for the client, never the photo's own note
  },
): PortalPhotoDTO {
  return {
    id: m.id,
    takenOn: m.takenAt ? workDay(m.takenAt) : null,
    caption: m.publication?.caption ?? null,
    section: photoSection(m),
  };
}

/** One accepted day: client-facing task labels and the reviewer's client note — never internal text. */
export interface PortalDayDTO {
  workDate: string;
  items: string[];
  note: string | null;
}

export function toPortalDay(r: {
  workDate: Date;
  clientNote: string | null;
  tasks: { title: string; clientLabel: string | null; clientVisible: boolean; status: string }[];
}): PortalDayDTO {
  return {
    workDate: r.workDate.toISOString().slice(0, 10),
    // only the client wording is ever shown; a task without one stays internal (authz review)
    items: r.tasks
      .filter((t) => t.clientVisible && t.status === "DONE" && !!t.clientLabel?.trim())
      .map((t) => t.clientLabel!.trim()),
    note: r.clientNote,
  };
}

const workDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

// ───────── phase 7: invoices, payments, the lock card, chat, estimate summary ─────────

const money = (v: { toString(): string } | string | null | undefined) =>
  v === null || v === undefined ? null : round2(v.toString()).toFixed(2);

export interface PortalInvoiceDTO {
  id: string;
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  status: "ISSUED" | "PARTIALLY_PAID" | "PAID";
  total: string;
  paid: string;
  open: string;
  lines: { description: string; qty: string; unitPrice: string; lineTotal: string }[];
}

export function toPortalInvoice(i: {
  id: string;
  number: string | null;
  issueDate: Date | null;
  dueDate: Date | null;
  status: string;
  total: { toString(): string };
  paidAmount: { toString(): string };
  lines: {
    description: string;
    qty: { toString(): string };
    unitPrice: { toString(): string };
    lineTotal: { toString(): string };
  }[];
}): PortalInvoiceDTO {
  const total = round2(i.total.toString());
  const paid = round2(i.paidAmount.toString());
  return {
    id: i.id,
    number: i.number,
    issueDate: day(i.issueDate),
    dueDate: day(i.dueDate),
    status: i.status as PortalInvoiceDTO["status"],
    total: total.toFixed(2),
    paid: paid.toFixed(2),
    open: invoiceOpenAmount(total, paid).toFixed(2),
    lines: i.lines.map((l) => ({
      description: l.description,
      qty: D(l.qty.toString()).toString(),
      unitPrice: money(l.unitPrice)!,
      lineTotal: money(l.lineTotal)!,
    })),
  };
}

export interface PortalPaymentDTO {
  id: string;
  date: string;
  amount: string;
  method: string;
  invoices: string[];
}

export function toPortalPayment(p: {
  id: string;
  receivedAt: Date;
  method: string;
  /** The payment's allocations to this project's invoices only. */
  allocations: { amount: { toString(): string }; invoice: { number: string | null } }[];
}): PortalPaymentDTO {
  return {
    id: p.id,
    date: p.receivedAt.toISOString().slice(0, 10),
    // this project's share: one payment can cover invoices of several projects of the same client
    amount: money(sum(p.allocations.map((a) => a.amount.toString())))!,
    method: p.method,
    invoices: [...new Set(p.allocations.map((a) => a.invoice.number ?? "").filter(Boolean))],
  };
}

/** The only thing a locked client sees: what to pay, by when, and how. */
export interface PortalLockDTO {
  invoiceId: string | null;
  invoiceNumber: string | null;
  amountDue: string;
  dueDate: string | null;
  message: string | null;
  instructions: string | null;
}

export function toPortalLock(l: {
  invoice: {
    id: string;
    number: string | null;
    total: { toString(): string };
    paidAmount: { toString(): string };
    dueDate: Date | null;
  } | null;
  message: string | null;
  instructions: string | null;
}): PortalLockDTO {
  const due = l.invoice ? invoiceOpenAmount(l.invoice.total.toString(), l.invoice.paidAmount.toString()) : D("0");
  return {
    invoiceId: l.invoice?.id ?? null,
    invoiceNumber: l.invoice?.number ?? null,
    amountDue: due.toFixed(2),
    dueDate: day(l.invoice?.dueDate ?? null),
    message: l.message,
    instructions: l.instructions || null,
  };
}

/** Card types a client may see, field by field (card JSON is free-form internally). */
export type PortalCardDTO =
  | { type: "photos_published"; count: number; caption: string | null }
  | { type: "invoice_request"; invoiceNumber: string | null; amount: string | null }
  | { type: "payment_received"; amount: string | null }
  | { type: "change_order"; code: string | null };

export function toPortalCard(card: unknown): PortalCardDTO | null {
  if (!card || typeof card !== "object") return null;
  const c = card as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  switch (c.type) {
    case "photos_published":
      return { type: "photos_published", count: Number(c.count) || 0, caption: s(c.caption) };
    case "invoice_request":
      return { type: "invoice_request", invoiceNumber: s(c.invoiceNumber), amount: s(c.open) };
    case "payment_received":
      return { type: "payment_received", amount: s(c.amount) };
    case "change_order":
      return { type: "change_order", code: s(c.code) };
    default:
      return null;
  }
}

/** A file on a message: a photo shows its thumbnail, a document its name and size. */
export interface PortalAttachmentDTO {
  id: string;
  name: string | null;
  size: number | null;
  image: boolean;
}

export interface PortalMessageDTO {
  id: string;
  author: string | null;
  mine: boolean;
  body: string | null;
  card: PortalCardDTO | null;
  attachments: PortalAttachmentDTO[];
  createdAt: string;
  edited: boolean;
  deleted: boolean;
}

export function toPortalMessage(
  m: {
    id: string;
    authorId: string | null;
    author: { name: string } | null;
    body: string | null;
    card: unknown;
    createdAt: Date;
    editedAt: Date | null;
    deletedAt: Date | null;
    media: { id: string; mime?: string; fileName?: string | null; sizeBytes?: number | null }[];
  },
  me: string,
): PortalMessageDTO {
  const deleted = !!m.deletedAt;
  return {
    id: m.id,
    author: m.author?.name ?? null,
    mine: m.authorId === me,
    body: deleted ? null : m.body,
    card: deleted ? null : toPortalCard(m.card),
    attachments: deleted
      ? []
      : m.media.map((x) => {
          // images are stored as WebP; everything else (PDF, sheets, drawings) is a download
          const image = !x.mime || x.mime === "image/webp";
          return { id: x.id, name: image ? null : (x.fileName ?? null), size: x.sizeBytes ?? null, image };
        }),
    createdAt: m.createdAt.toISOString(),
    edited: !!m.editedAt,
    deleted,
  };
}

// ───────── the client's own documents: quotations and estimates sent to them ─────────

export interface PortalQuotationDTO {
  id: string;
  number: string;
  status: DisplayStatus;
  date: string | null;
  validUntil: string | null;
  total: string;
}

export function toPortalQuotation(q: {
  id: string;
  number: string;
  status: string;
  sentAt: Date | null;
  validUntil: Date | null;
  total: { toString(): string };
  invoices: { status: string }[];
}): PortalQuotationDTO {
  return {
    id: q.id,
    number: q.number,
    status: displayStatus(q.status, q.invoices),
    date: q.sentAt ? workDay(q.sentAt) : null,
    validUntil: day(q.validUntil),
    total: money(q.total)!,
  };
}

/** An estimate that was sent and awaits the client's decision (the office records it): read-only, no line prices. */
export interface PortalSentEstimateDTO {
  versionId: string;
  number: string | null;
  title: string;
  versionNo: number;
  date: string | null;
  validUntil: string | null;
  total: string;
  sections: { title: string; lines: { description: string; qty: string; unit: string }[] }[];
}

export function toPortalSentEstimate(
  v: {
    id: string;
    versionNo: number;
    titleSnapshot: string | null;
    sentAt: Date | null;
    validUntil: Date | null;
    grandTotal: { toString(): string };
    estimate: { number: string | null; title: string };
    sections: {
      titleAr: string;
      lines: { descriptionSnapshotAr: string; qty: { toString(): string }; unitSnapshot: string }[];
    }[];
  },
  unit: (code: string) => string,
): PortalSentEstimateDTO {
  return {
    versionId: v.id,
    number: v.estimate.number,
    title: v.titleSnapshot ?? v.estimate.title,
    versionNo: v.versionNo,
    date: v.sentAt ? workDay(v.sentAt) : null,
    validUntil: day(v.validUntil),
    total: money(v.grandTotal)!,
    sections: v.sections.map((s) => ({
      title: s.titleAr,
      lines: s.lines.map((l) => ({
        description: l.descriptionSnapshotAr,
        qty: D(l.qty.toString()).toString(),
        unit: unit(l.unitSnapshot),
      })),
    })),
  };
}

/** What belongs to the client rather than to one project. */
export interface PortalDocumentsDTO {
  quotations: PortalQuotationDTO[];
  estimates: PortalSentEstimateDTO[];
  invoices: PortalInvoiceDTO[];
  payments: PortalPaymentDTO[];
}

/** Accepted estimate in client terms: what will be done and the agreed total — no prices per line, no breakdown. */
export interface PortalEstimateDTO {
  /** The accepted version (for its client PDF). */
  accepted: string | null;
  versionNo: number | null;
  total: string | null;
  /** Estimates sent to the client that await a decision. */
  sent: PortalSentEstimateDTO[];
  sections: { title: string; lines: { description: string; qty: string; unit: string; progress: string | null }[] }[];
  changeOrders: {
    id: string;
    code: string;
    title: string;
    status: string;
    total: string;
    lines: { description: string; qtyDelta: string; unit: string }[];
  }[];
}
