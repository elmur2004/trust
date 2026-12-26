/**
 * Which PDFs a client may download (used by /api/pdf). Ownership first, so another client's id is always "not found";
 * then the portal lock: only the lock's own invoice opens for a locked project; a project's accepted estimate follows
 * that project's lock; quotations, estimates and invoices without a project are closed while any project is locked.
 */
import "server-only";
import { assertCan, LIST, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { Forbidden, NotFound } from "@/lib/errors";
import { activeLock, assertClientPortalOpen, assertPortalOpen, lockedError } from "./lock";

const missing = () => NotFound("المستند");

export async function assertPortalPdf(
  ctx: Ctx,
  kind: "estimate" | "quotation" | "invoice",
  id: string,
  variant: string | undefined,
) {
  assertCan(ctx, "portal.view");
  const clientId = ctx.clientId;
  if (!clientId) throw Forbidden();

  if (kind === "invoice") {
    assertCan(ctx, "invoice.viewOwn", LIST);
    const inv = await db.invoice.findUnique({
      where: { id },
      select: { clientId: true, status: true, projectId: true, project: { select: { status: true } } },
    });
    if (!inv || inv.clientId !== clientId || inv.status === "DRAFT" || inv.status === "VOID") throw missing();
    if (inv.projectId && inv.project?.status !== "CANCELLED") {
      const lock = await activeLock(inv.projectId);
      if (lock && lock.invoiceId !== id) throw await lockedError(lock);
    } else await assertClientPortalOpen(clientId);
    return;
  }

  if (kind === "quotation") {
    assertCan(ctx, "quotation.viewOwn", { list: true });
    const q = await db.quotation.findUnique({
      where: { id },
      select: { clientId: true, status: true, replacedById: true },
    });
    if (!q || q.clientId !== clientId || q.replacedById || !["SENT", "ACCEPTED", "INVOICED"].includes(q.status))
      throw missing();
  } else {
    assertCan(ctx, "estimate.viewOwn", LIST);
    const v = await db.estimateVersion.findUnique({
      where: { id },
      select: { status: true, estimate: { select: { clientId: true } } },
    });
    if (!v || v.estimate.clientId !== clientId || (v.status !== "SENT" && v.status !== "ACCEPTED")) throw missing();
    // the summary only: the other variants are the office's choice to hand out
    if (variant && variant !== "client-summary") throw Forbidden();
    // the accepted estimate of a project is that project's document: it follows that project's lock only
    const project = await db.project.findFirst({
      where: { acceptedVersionId: id, clientId, status: { not: "CANCELLED" } },
      select: { id: true },
    });
    if (project) return assertPortalOpen(project.id);
  }
  await assertClientPortalOpen(clientId);
}
