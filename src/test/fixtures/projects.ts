/** Phase 4 builders: an ACCEPTED estimate version for a client (brick catalog, two lines, 30/70 payment terms). */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Ctx } from "@/lib/auth/permissions";
import { decide } from "@/modules/approvals/service";
import * as est from "@/modules/estimates/service";
import { buildBrickCatalog } from "./catalog";

export async function buildAcceptedVersion(db: PrismaClient, manager: Ctx, opts: { qty?: string } = {}) {
  const cat = await buildBrickCatalog(db);
  const tag = randomUUID().slice(0, 6);
  const client = await db.client.create({
    data: { code: `CL-P-${tag}`, name: `عميل مشروع ${tag}`, phone: "01011112222", stage: "ESTIMATE" },
  });
  const e = await est.createEstimate(manager, {
    from: { kind: "blank" },
    title: `فيلا ${tag}`,
    regionId: cat.region.id,
    clientId: client.id,
  });
  const { sectionId } = await est.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
  await est.addLine(manager, {
    versionId: e.versionId,
    sectionId,
    catalogItemId: cat.item.id,
    qty: opts.qty ?? "100",
    clientSuppliedMaterials: false,
  });
  await est.setPaymentTerms(manager, {
    versionId: e.versionId,
    terms: [
      { label: "مقدم", percent: "30" },
      { label: "عند التسليم", percent: "70" },
    ],
  });
  await est.submitForReview(manager, e.versionId);
  const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: e.versionId, status: "PENDING" } });
  await decide(manager, { requestId: req.id, decision: "APPROVED" });
  await est.sendVersion(manager, e.versionId);
  await est.recordClientDecision(manager, { versionId: e.versionId, decision: "ACCEPTED" });
  return { cat, client, versionId: e.versionId, estimateId: e.estimateId };
}
