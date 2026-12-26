/**
 * Portal lock (docs/modules/09-custody-finance-portal.md): while a project has an unreleased lock, its client sees
 * only the invoice card. Phase 6 applies it to media and zip routes; phase 7 adds the layout guard, chat and SSE.
 */
import "server-only";
import { db, type Tx } from "@/lib/db";
import { Locked } from "@/lib/errors";
import { toPortalLock } from "./dto.portal";

/** The active lock of a project (unreleased, and no accountant override running), or null. */
export async function activeLock(projectId: string, now = new Date(), tx: Tx | typeof db = db) {
  return tx.portalLock.findFirst({
    where: {
      projectId,
      releasedAt: null,
      OR: [{ overrideUntil: null }, { overrideUntil: { lt: now } }],
    },
    select: { id: true, invoiceId: true, message: true },
    orderBy: { lockedAt: "desc" },
  });
}

/**
 * The client's locked project, if any. Documents that are the client's rather than one project's (quotations, sent
 * estimates, invoices without a project) are closed while any of their projects is locked. A cancelled project is
 * left out: the client has no page for it, so nothing could tell them what to pay.
 */
export async function clientActiveLock(clientId: string, now = new Date()) {
  return db.portalLock.findFirst({
    where: {
      project: { clientId, status: { not: "CANCELLED" } },
      releasedAt: null,
      OR: [{ overrideUntil: null }, { overrideUntil: { lt: now } }],
    },
    select: { id: true, projectId: true, invoiceId: true, message: true },
    orderBy: { lockedAt: "desc" },
  });
}

/** The 423 answer: what to pay, its number, by when, and the accountant's message. */
export async function lockedError(lock: { id: string; invoiceId: string | null; message: string | null }) {
  const invoice = lock.invoiceId
    ? await db.invoice.findUnique({
        where: { id: lock.invoiceId },
        select: { id: true, number: true, total: true, paidAmount: true, dueDate: true },
      })
    : null;
  const { invoiceId, invoiceNumber, amountDue, dueDate, message } = toPortalLock({
    invoice,
    message: lock.message,
    instructions: null,
  });
  return Locked("البوابة مقفولة لحد سداد الفاتورة", {
    lockId: lock.id,
    invoiceId,
    invoiceNumber,
    amountDue,
    dueDate,
    message,
  });
}

/** Throws 423 for a client when the project is locked. */
export async function assertPortalOpen(projectId: string) {
  const lock = await activeLock(projectId);
  if (lock) throw await lockedError(lock);
}

/** Throws 423 while any project of this client is locked. */
export async function assertClientPortalOpen(clientId: string) {
  const lock = await clientActiveLock(clientId);
  if (lock) throw await lockedError(lock);
}
