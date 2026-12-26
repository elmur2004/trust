/**
 * Phase 4 seed through the real services: the villa (PRJ-2026-0001) gets its accepted estimate linked (stock plan +
 * milestones), receipts, an issue and a worker return, one over-plan receipt waiting for approval, an approved change
 * order, a contractor with a payment, and a transfer to the Zagazig flat waiting for confirmation. Idempotent: skips
 * when the villa already has a linked version. Also bumps the PROJECT sequence past the scope-demo codes.
 */
import sharp from "sharp";
import { uploadImage } from "../src/modules/media/service";
import type { PrismaClient } from "../src/generated/prisma/client";
import type { Ctx } from "../src/lib/auth/permissions";
import * as stock from "../src/modules/inventory/service";
import * as co from "../src/modules/projects/change-orders";
import * as contractors from "../src/modules/projects/contractors";
import * as projects from "../src/modules/projects/service";

export async function seedProjects(db: PrismaClient) {
  const year = "2026";
  const maxCode = await db.project.findFirst({
    where: { code: { startsWith: `PRJ-${year}-` } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const next = maxCode ? Number(maxCode.code.slice(-4)) + 1 : 1;
  await db.sequence.upsert({
    where: { key: `PROJECT-${year}` },
    update: {},
    create: { key: `PROJECT-${year}`, prefix: `PRJ-${year}-`, nextValue: next, padding: 4 },
  });

  const villa = await db.project.findUnique({ where: { code: "PRJ-2026-0001" } });
  const flat = await db.project.findUnique({ where: { code: "PRJ-2026-0002" } });
  if (!villa || !flat) return { linked: false };
  if (villa.acceptedVersionId) return { linked: false };

  const user = (username: string) => db.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
  const manager: Ctx = { userId: (await user("mahmoud")).id, role: "MANAGER" };
  const accountant: Ctx = { userId: (await user("ahmed.acc")).id, role: "ACCOUNTANT" };
  const shaimaa: Ctx = { userId: (await user("shaimaa")).id, role: "SITE_ENGINEER", projectIds: [villa.id] };

  const version = await db.estimateVersion.findFirst({
    where: { status: "ACCEPTED", estimate: { clientId: villa.clientId, title: { startsWith: "فيلا الشروق" } } },
    select: { id: true },
  });
  if (!version) return { linked: false };
  await projects.linkPlanFromVersion(manager, { projectId: villa.id, versionId: version.id });

  const plan = await db.stockPlan.findMany({
    where: { projectId: villa.id },
    include: { material: { select: { nameAr: true, baseUnitId: true, purchaseUnitId: true } } },
    orderBy: { revisedQty: "desc" },
  });
  const supplier = await db.supplier.findFirst({ where: { isActive: true }, orderBy: { name: "asc" } });
  const contractor = await db.contractor.findFirst({ where: { isActive: true, trades: { has: "مباني" } } });
  if (!supplier || plan.length < 3) return { linked: true };

  // what a site movement carries: the engineer's signature, and why the delivery has no photo (sample data has none)
  const scribble = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="320" height="160" fill="#fff"/><path d="M20 110 C70 20 100 150 150 80 S230 60 300 95" stroke="#111" stroke-width="3" fill="none"/></svg>',
    ),
  )
    .png()
    .toBuffer();
  const signed = async () =>
    (await uploadImage(shaimaa, { data: scribble, mime: "image/png", kind: "SIGNATURE", projectId: villa.id })).mediaId;
  const noPhotoReason = "بيانات تجريبية";

  // receipts within plan: half of the three biggest materials
  const [a, b, c] = plan;
  for (const p of [a!, b!, c!]) {
    const qty = p.revisedQty.div(2).toDecimalPlaces(0, 1).toFixed(0);
    if (Number(qty) <= 0) continue;
    await stock.postMovement(shaimaa, {
      projectId: villa.id,
      type: "RECEIPT",
      materialId: p.materialId,
      qty,
      unitId: p.material.baseUnitId,
      supplierId: supplier.id,
      noPhotoReason,
      signatureAssetId: await signed(),
    });
  }
  // issue to a contractor and the end-of-day return ("طلع 10 ورجع 3")
  if (contractor) {
    const issued = a!.revisedQty.div(10).toDecimalPlaces(0, 1).toFixed(0);
    await stock.postMovement(shaimaa, {
      projectId: villa.id,
      type: "ISSUE",
      materialId: a!.materialId,
      qty: issued,
      unitId: a!.material.baseUnitId,
      contractorId: contractor.id,
      signatureAssetId: await signed(),
    });
    await stock.postMovement(shaimaa, {
      projectId: villa.id,
      type: "RETURN_FROM_WORKER",
      materialId: a!.materialId,
      qty: "3",
      unitId: a!.material.baseUnitId,
      contractorId: contractor.id,
    });
    await contractors.assignContractor(manager, {
      projectId: villa.id,
      contractorId: contractor.id,
      trade: "مباني",
      basis: "PER_UNIT",
      agreedRate: "85",
      startedAt: "2026-10-05",
    });
    await contractors.recordContractorPayment(accountant, {
      projectId: villa.id,
      contractorId: contractor.id,
      amount: "15000",
      method: "CASH",
      paidAt: "2026-11-01",
      note: "دفعة تحت الحساب",
    });
  }
  // over-plan receipt waiting for the manager (shows in /approvals)
  await stock.postMovement(shaimaa, {
    projectId: villa.id,
    type: "RECEIPT",
    materialId: c!.materialId,
    qty: c!.revisedQty.toFixed(3),
    unitId: c!.material.baseUnitId,
    supplierId: supplier.id,
    varianceReason: "هالك زيادة في أعمال الدور الأرضي",
    noPhotoReason,
    signatureAssetId: await signed(),
  });
  // approved change order: more walls
  const line = await db.estimateLine.findFirst({
    where: { versionId: version.id, catalogItemId: { not: null } },
    orderBy: { sortOrder: "asc" },
  });
  if (line) {
    const order = await co.createChangeOrder(manager, {
      projectId: villa.id,
      title: "زيادة حوائط غرفة السطح",
      reason: "طلب العميل بعد زيارة الموقع",
    });
    await co.addChangeOrderLine(manager, {
      changeOrderId: order.changeOrderId,
      estimateLineId: line.id,
      qtyDelta: "12",
    });
    await co.submitChangeOrder(manager, order.changeOrderId);
    await co.recordChangeOrderDecision(manager, { changeOrderId: order.changeOrderId, decision: "APPROVED" });
    const draft = await co.createChangeOrder(manager, { projectId: villa.id, title: "تعديل أرضيات الريسبشن" });
    await co.addChangeOrderLine(manager, {
      changeOrderId: draft.changeOrderId,
      descriptionAr: "فرق تشطيب رخام بدل بورسلين",
      unitCode: "m2",
      qtyDelta: "40",
      unitPrice: "350",
    });
  }
  // a transfer to the Zagazig flat, waiting for its engineer to confirm
  await stock.createTransfer(manager, {
    fromProjectId: villa.id,
    toProjectId: flat.id,
    materialId: b!.materialId,
    qty: "1",
    unitId: b!.material.baseUnitId,
    reason: "زيادة عن احتياج الفيلا",
  });
  return { linked: true };
}
