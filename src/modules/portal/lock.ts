/**
 * Portal lock (docs/modules/09-custody-finance-portal.md): while a project has an unreleased lock, its client sees
 * only the invoice card. Phase 6 applies it to media and zip routes; phase 7 adds the layout guard, chat and SSE.
 */
import "server-only";
import { db } from "@/lib/db";
import { Locked } from "@/lib/errors";

/** The active lock of a project (unreleased, and no accountant override running), or null. */
export async function activeLock(projectId: string, now = new Date()) {
  return db.portalLock.findFirst({
    where: {
      projectId,
      releasedAt: null,
      OR: [{ overrideUntil: null }, { overrideUntil: { lt: now } }],
    },
    select: { id: true, invoiceId: true, message: true },
    orderBy: { lockedAt: "desc" },
  });
}

/** Throws 423 for a client when the project is locked. */
export async function assertPortalOpen(projectId: string) {
  const lock = await activeLock(projectId);
  if (lock)
    throw Locked("البوابة مقفولة لحد سداد الفاتورة", {
      lockId: lock.id,
      invoiceId: lock.invoiceId,
      message: lock.message,
    });
}
