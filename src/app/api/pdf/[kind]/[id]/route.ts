import { z } from "zod";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { route } from "@/lib/http/route";
import { enqueue } from "@/lib/jobs/enqueue";
import { storage } from "@/lib/storage";
import { PDF_VARIANTS } from "@/modules/estimates/schema";
import { PDF_KINDS, pdfKeyFor, type PdfKind } from "@/pdf/keys";

export const dynamic = "force-dynamic";

const params = z.object({ kind: z.enum(PDF_KINDS), id: z.string().regex(/^[a-z0-9]{20,40}$/) });
const query = z.object({ variant: z.enum(PDF_VARIANTS).optional() });

/**
 * Permission per kind (and per variant for estimates), checked on every download. A client may download their own
 * issued invoices (phase 7 — also while the portal is locked: it is what they have to pay).
 */
async function authorize(ctx: Ctx, kind: PdfKind, id: string, variant: string | undefined) {
  if (kind === "estimate") {
    assertCan(ctx, "estimate.view");
    if (variant === "internal-costing") assertCan(ctx, "estimate.viewInternalCosts");
  } else if (kind === "quotation") assertCan(ctx, "quotation.manage");
  else if (kind === "payslip") {
    // payroll staff; or the employee's own payslip once the run is approved (dispute window on)
    if (can(ctx, "payroll.view")) return;
    assertCan(ctx, "payroll.viewOwnPayslip", { list: true });
    const p = await db.payslip.findUnique({
      where: { id },
      select: { employee: { select: { userId: true } }, run: { select: { status: true } } },
    });
    if (!p || p.employee.userId !== ctx.userId || !["DISPUTE_WINDOW", "LOCKED", "PAID"].includes(p.run.status))
      throw NotFound("المستند");
  } else if (ctx.role === "CLIENT") {
    assertCan(ctx, "invoice.viewOwn", { list: true });
    const inv = await db.invoice.findUnique({ where: { id }, select: { clientId: true, status: true } });
    if (!inv || inv.clientId !== ctx.clientId || inv.status === "DRAFT" || inv.status === "VOID")
      throw NotFound("المستند");
  } else assertCan(ctx, "finance.view");
}

/**
 * GET|HEAD /api/pdf/:kind/:id[?variant=…] — missing file → enqueue the render, 202; the UI polls.
 * Production serves through nginx (X-Accel-Redirect to /protected-media/); dev streams the file.
 */
async function handle(req: Request, p: Promise<{ kind: string; id: string }>, head: boolean) {
  const ctx = await requireCtx();
  const { kind, id } = params.parse(await p);
  const { variant } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  if (variant && kind !== "estimate") throw NotFound("المستند");
  await authorize(ctx, kind, id, variant);
  const key = await pdfKeyFor(db, kind, id, variant ?? "client-summary");
  if (!key) throw NotFound("المستند");
  const asset = await db.mediaAsset.findUnique({ where: { storageKey: key }, select: { id: true } });
  if (!asset) {
    await enqueue(
      "pdf.render",
      { kind, id, variant: kind === "estimate" ? (variant ?? "client-summary") : undefined, requestedById: ctx.userId },
      { singletonKey: key },
    );
    return Response.json({ ok: true, data: { status: "pending" } }, { status: 202, headers: { "Retry-After": "2" } });
  }
  const headers = {
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${kind}${variant ? `-${variant}` : ""}.pdf"`,
    "Cache-Control": "private, no-store",
  };
  if (head) return new Response(null, { status: 200, headers });
  if (process.env.MEDIA_ACCEL === "1")
    return new Response(null, { status: 200, headers: { ...headers, "X-Accel-Redirect": storage.internalUrl(key) } });
  return new Response(new Uint8Array(await storage.get(key)), { status: 200, headers });
}

export const GET = route<{ kind: string; id: string }>((req, { params: p }) => handle(req, p, false));
export const HEAD = route<{ kind: string; id: string }>((req, { params: p }) => handle(req, p, true));
