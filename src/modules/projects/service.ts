/**
 * Projects (docs/modules/05-projects-inventory.md, docs/plans/phase-4.md Q1–Q5). A project is created from an
 * ACCEPTED estimate version (stock plan = BOM roll-up, milestones = payment terms) or manually (plan linked
 * later). Writes: project.manage / project.members (O, M). Lock order: EstimateVersion → StockPlan (sorted by
 * materialId) → Project → Client → `nextNumber` last (the stock paths lock plan rows before the project too).
 */
import "server-only";
import { ensureConversations } from "@/modules/chat/service";
import { audit } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, NotFound, Validation } from "@/lib/errors";
import { bomRollup, bomUnitCosts, percentsSumTo100, splitByPercents, type Decimal } from "@/lib/money";
import { nextNumber } from "@/lib/sequence";
import { asDbDate, workDateOf } from "@/lib/time";
import { advanceStageInTx, clientEvent } from "@/modules/crm/service";
import { addPlanRevision, createPlanRow } from "@/modules/inventory/core";
import { getSetting } from "@/modules/settings/service";
import {
  createProjectInput,
  linkPlanInput,
  memberInput,
  removeMemberInput,
  setStatusInput,
  updateProjectInput,
  type CreateProjectInput,
  type UpdateProjectInput,
} from "./schema";
import { activationBlockers, canMove, MEMBER_ROLES_FOR_USER, STAGE_FOR, type ProjectStatus } from "./status";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

async function lockProject(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<
    {
      id: string;
      status: ProjectStatus;
      clientId: string;
      lat: string | null;
      lng: string | null;
      acceptedVersionId: string | null;
      code: string;
    }[]
  >`SELECT "id", "status"::text AS "status", "clientId", "lat"::text AS "lat", "lng"::text AS "lng", "acceptedVersionId", "code"
    FROM "Project" WHERE "id" = ${projectId} FOR UPDATE`;
  if (!rows[0]) throw NotFound("المشروع");
  return rows[0];
}

async function acceptedVersion(tx: Tx, versionId: string) {
  // the version is frozen once sent; FOR SHARE keeps a concurrent "create project" honest until the unique index
  const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "EstimateVersion" WHERE "id" = ${versionId} FOR SHARE`;
  if (!rows[0]) throw NotFound("نسخة المقايسة");
  if (rows[0].status !== "ACCEPTED")
    throw Conflict("VERSION_NOT_ACCEPTED", "المشروع بيتعمل من مقايسة العميل وافق عليها بس");
  return tx.estimateVersion.findUniqueOrThrow({
    where: { id: versionId },
    select: {
      id: true,
      versionNo: true,
      regionId: true,
      grandTotal: true,
      estimate: { select: { id: true, title: true, clientId: true } },
      paymentTerms: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { label: true, percent: true } },
      lines: {
        select: {
          qty: true,
          clientSuppliedMaterials: true,
          components: { select: { materialId: true, qtyPerUnit: true, wastePct: true, unitPriceSnapshot: true } },
        },
      },
    },
  });
}

type Version = Awaited<ReturnType<typeof acceptedVersion>>;

/** INITIAL plan revisions from the version's BOM roll-up (one row per material, base unit, sorted by material). */
async function applyInitialPlan(tx: Tx, actorId: string, projectId: string, v: Version) {
  const lines = v.lines.map((l) => ({
    qty: l.qty,
    clientSuppliedMaterials: l.clientSuppliedMaterials,
    components: l.components.map((c) => ({
      materialId: c.materialId,
      qtyPerUnit: c.qtyPerUnit,
      wastePct: c.wastePct,
      unitPrice: c.unitPriceSnapshot,
    })),
  }));
  const qty = bomRollup(lines);
  const unitCost = bomUnitCosts(lines);
  const materialIds = [...qty.keys()].sort();
  const existing = new Map(
    (
      await tx.$queryRaw<{ id: string; materialId: string }[]>`
        SELECT "id", "materialId" FROM "StockPlan" WHERE "projectId" = ${projectId} ORDER BY "materialId" FOR UPDATE`
    ).map((r) => [r.materialId, r.id]),
  );
  let rows = 0;
  for (const materialId of materialIds) {
    const q = qty.get(materialId)! as Decimal;
    if (!q.gt(0)) continue;
    const planId = existing.get(materialId) ?? (await createPlanRow(tx, projectId, materialId, null));
    await tx.stockPlan.update({
      where: { id: planId },
      data: { plannedUnitCost: unitCost.get(materialId) ?? null, sourceVersionId: v.id },
    });
    await addPlanRevision(tx, { planId, source: "INITIAL", sourceId: v.id, delta: q, actorId });
    rows += 1;
  }
  return rows;
}

async function createMilestones(tx: Tx, projectId: string, v: Version) {
  const terms = v.paymentTerms;
  if (terms.length === 0 || !percentsSumTo100(terms.map((t) => t.percent))) {
    await tx.paymentMilestone.create({
      data: { projectId, label: "إجمالي العقد", percent: "100", amount: v.grandTotal, sortOrder: 0 },
    });
    return 1;
  }
  const amounts = splitByPercents(
    v.grandTotal,
    terms.map((t) => t.percent),
  );
  await tx.paymentMilestone.createMany({
    data: terms.map((t, i) => ({ projectId, label: t.label, percent: t.percent, amount: amounts[i]!, sortOrder: i })),
  });
  return terms.length;
}

export async function createProject(ctx: Ctx, raw: CreateProjectInput) {
  assertCan(ctx, "project.manage");
  const i = createProjectInput.parse(raw);
  try {
    return await db.$transaction(
      async (tx) => {
        const v = i.fromVersionId ? await acceptedVersion(tx, i.fromVersionId) : null;
        if (v) {
          const dup = await tx.project.findFirst({ where: { acceptedVersionId: v.id }, select: { code: true } });
          if (dup) throw Conflict("PROJECT_EXISTS", `المقايسة دي اتعمل منها مشروع قبل كده (${dup.code})`);
        }
        const clientId = v ? v.estimate.clientId : i.clientId!;
        if (!clientId) throw Validation("المقايسة مش مربوطة بعميل", [{ message: "CLIENT_REQUIRED" }]);
        const client = await tx.client.findUnique({
          where: { id: clientId },
          select: { id: true, name: true, regionId: true },
        });
        if (!client) throw NotFound("العميل");
        const name = i.name ?? v?.estimate.title ?? client.name;
        const radiusDefault = await getSetting(tx, "attendance.radiusDefaultM");
        const p = await tx.project.create({
          data: {
            code: `PENDING-${crypto.randomUUID()}`,
            name,
            clientId,
            estimateId: v?.estimate.id ?? null,
            acceptedVersionId: v?.id ?? null,
            regionId: i.regionId ?? v?.regionId ?? client.regionId ?? null,
            address: i.address,
            lat: i.lat ?? null,
            lng: i.lng ?? null,
            radiusM: i.radiusM ?? Math.min(1000, Math.max(20, Number(radiusDefault) || 100)),
            status: "PLANNED",
            startDate: i.startDate ? asDbDate(i.startDate) : null,
            plannedEndDate: i.plannedEndDate ? asDbDate(i.plannedEndDate) : null,
            createdById: ctx.userId,
          },
          select: { id: true },
        });
        await tx.store.create({ data: { kind: "SITE", name: `مخزن ${name}`.slice(0, 200), projectId: p.id } });
        await ensureConversations(tx, p.id); // phase 7: the client chat and the internal chat
        let planRows = 0;
        let milestones = 0;
        if (v) {
          planRows = await applyInitialPlan(tx, ctx.userId, p.id, v);
          milestones = await createMilestones(tx, p.id, v);
        }
        await clientEvent(tx, {
          clientId,
          type: "project",
          body: name,
          data: { projectId: p.id },
          actorId: ctx.userId,
        });
        const year = workDateOf(new Date()).slice(0, 4);
        const code = await nextNumber(tx, `PROJECT-${year}`, `PRJ-${year}-`);
        await tx.project.update({ where: { id: p.id }, data: { code } });
        await audit(tx, {
          actorId: ctx.userId,
          action: "project.create",
          entityType: "Project",
          entityId: p.id,
          after: { code, name, clientId, fromVersionId: v?.id ?? null, planRows, milestones },
        });
        return { projectId: p.id, code, planRows, milestones };
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (isUniqueViolation(e) && i.fromVersionId)
      throw Conflict("PROJECT_EXISTS", "المقايسة دي اتعمل منها مشروع قبل كده");
    throw e;
  }
}

export async function updateProject(ctx: Ctx, raw: UpdateProjectInput) {
  assertCan(ctx, "project.manage");
  const i = updateProjectInput.parse(raw);
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, i.projectId);
    if (p.status === "CLOSED") throw Conflict("PROJECT_CLOSED", "المشروع مقفول");
    if (p.status !== "PLANNED" && i.lat === null)
      throw Validation("المشروع شغال؛ لازم يفضل له موقع على الخريطة", [{ message: "GEOFENCE_REQUIRED" }]);
    const before = await tx.project.findUniqueOrThrow({
      where: { id: p.id },
      select: {
        name: true,
        address: true,
        regionId: true,
        lat: true,
        lng: true,
        radiusM: true,
        startDate: true,
        plannedEndDate: true,
      },
    });
    await tx.project.update({
      where: { id: p.id },
      data: {
        name: i.name,
        address: i.address,
        regionId: i.regionId ?? null,
        lat: i.lat,
        lng: i.lng,
        radiusM: i.radiusM,
        startDate: i.startDate ? asDbDate(i.startDate) : null,
        plannedEndDate: i.plannedEndDate ? asDbDate(i.plannedEndDate) : null,
      },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "project.update",
      entityType: "Project",
      entityId: p.id,
      before,
      after: i,
    });
    return { projectId: p.id };
  });
}

export async function setProjectStatus(ctx: Ctx, raw: { projectId: string; to: ProjectStatus; note?: string | null }) {
  assertCan(ctx, "project.manage");
  const i = setStatusInput.parse(raw);
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, i.projectId);
    if (p.status === i.to) return { projectId: p.id, status: p.status };
    if (!canMove(p.status, i.to))
      throw Conflict("STATUS_TRANSITION", "مينفعش تنقل المشروع للحالة دي من حالته الحالية", {
        from: p.status,
        to: i.to,
      });
    if (p.status === "PLANNED" && i.to === "ACTIVE") {
      const siteEngineers = await tx.projectMember.count({ where: { projectId: p.id, role: "SITE_ENGINEER" } });
      const blockers = activationBlockers({ lat: p.lat, lng: p.lng, siteEngineers });
      if (blockers.length)
        throw Validation(
          "قبل التشغيل: حدد موقع المشروع على الخريطة وضيف مهندس موقع",
          blockers.map((b) => ({ message: b })),
        );
    }
    if (i.to === "CLOSED") {
      const pending = await tx.stockMovement.count({
        where: { store: { projectId: p.id }, status: "PENDING_APPROVAL" },
      });
      if (pending) throw Conflict("PENDING_MOVEMENTS", "في حركات مخزن مستنية قرار؛ خلّصها قبل قفل المشروع");
      // an outgoing transfer still waiting at the other site would be stranded (its reversal needs this store open)
      const outgoing = await tx.stockMovement.count({
        where: { store: { projectId: p.id }, type: "TRANSFER_OUT", counterpartOf: { status: "PENDING_APPROVAL" } },
      });
      if (outgoing)
        throw Conflict("PENDING_MOVEMENTS", "في تحويلات خارجة لسه الموقع التاني ما استلمهاش؛ خلّصها قبل قفل المشروع");
      // a spend still waiting would land on a closed project's costs, or leave the engineer's custody unsettled
      const spends = await tx.custodyTransaction.count({
        where: { projectId: p.id, type: "SPEND", status: "PENDING" },
      });
      if (spends) throw Conflict("PENDING_CUSTODY", "في مصاريف عهدة مستنية مراجعة؛ خلّصها قبل قفل المشروع");
    }
    await tx.project.update({
      where: { id: p.id },
      data: { status: i.to, ...(i.to === "HANDED_OVER" ? { handedOverAt: new Date() } : {}) },
    });
    const stage = STAGE_FOR[i.to];
    if (stage)
      await advanceStageInTx(tx, {
        clientId: p.clientId,
        to: stage,
        event: i.to === "ACTIVE" ? `بدء التنفيذ: ${p.code}` : `تسليم المشروع: ${p.code}`,
        entityType: "Project",
        entityId: p.id,
        actorId: ctx.userId,
      });
    await audit(tx, {
      actorId: ctx.userId,
      action: "project.status",
      entityType: "Project",
      entityId: p.id,
      before: { status: p.status },
      after: { status: i.to, note: i.note },
    });
    return { projectId: p.id, status: i.to };
  });
}

export async function addMember(ctx: Ctx, raw: { projectId: string; userId: string; role: string }) {
  assertCan(ctx, "project.members");
  const i = memberInput.parse(raw);
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, i.projectId);
    if (p.status === "CLOSED") throw Conflict("PROJECT_CLOSED", "المشروع مقفول");
    const u = await tx.user.findUnique({ where: { id: i.userId }, select: { role: true, banned: true } });
    if (!u || u.banned) throw Validation("المستخدم موقوف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
    if (!(MEMBER_ROLES_FOR_USER[u.role] ?? []).includes(i.role))
      throw Validation("دور المستخدم مش مناسب للدور ده في الموقع", [{ message: "MEMBER_ROLE_MISMATCH" }]);
    if (i.role === "CLIENT") {
      const c = await tx.client.findUnique({ where: { id: p.clientId }, select: { portalUserId: true } });
      if (c?.portalUserId !== i.userId)
        throw Validation("حساب العميل لازم يكون حساب عميل المشروع نفسه", [{ message: "CLIENT_MISMATCH" }]);
    }
    await tx.projectMember.upsert({
      where: { projectId_userId: { projectId: p.id, userId: i.userId } },
      update: { role: i.role },
      create: { projectId: p.id, userId: i.userId, role: i.role },
    });
    await audit(tx, {
      actorId: ctx.userId,
      action: "project.members",
      entityType: "Project",
      entityId: p.id,
      after: { add: i },
    });
    return { ok: true };
  });
}

export async function removeMember(ctx: Ctx, input: { projectId: string; userId: string }) {
  assertCan(ctx, "project.members");
  const raw = removeMemberInput.parse(input);
  return db.$transaction(async (tx) => {
    const p = await lockProject(tx, raw.projectId);
    const m = await tx.projectMember.findUnique({
      where: { projectId_userId: { projectId: p.id, userId: raw.userId } },
    });
    if (!m) throw NotFound("عضو الفريق");
    if (m.role === "SITE_ENGINEER" && p.status === "ACTIVE") {
      const others = await tx.projectMember.count({
        where: { projectId: p.id, role: "SITE_ENGINEER", NOT: { userId: raw.userId } },
      });
      if (others === 0) throw Conflict("LAST_SITE_ENGINEER", "المشروع شغال ومحتاج مهندس موقع واحد على الأقل");
    }
    await tx.projectMember.delete({ where: { projectId_userId: { projectId: p.id, userId: raw.userId } } });
    await audit(tx, {
      actorId: ctx.userId,
      action: "project.members",
      entityType: "Project",
      entityId: p.id,
      after: { remove: m },
    });
    return { ok: true };
  });
}

/** A manual project links its accepted version later (plan + milestones), once. */
export async function linkPlanFromVersion(ctx: Ctx, raw: { projectId: string; versionId: string }) {
  assertCan(ctx, "project.manage");
  const i = linkPlanInput.parse(raw);
  try {
    return await db.$transaction(async (tx) => {
      const v = await acceptedVersion(tx, i.versionId);
      // stock lock order: StockPlan rows (sorted) before the Project row (receipts lock plan → project)
      await tx.$queryRaw`SELECT "id" FROM "StockPlan" WHERE "projectId" = ${i.projectId} ORDER BY "materialId" FOR UPDATE`;
      const p = await lockProject(tx, i.projectId);
      if (p.acceptedVersionId) throw Conflict("PLAN_LINKED", "المشروع مربوط بمقايسة قبل كده");
      if (p.status === "CLOSED" || p.status === "HANDED_OVER")
        throw Conflict("PROJECT_CLOSED", "المشروع اتسلّم أو اتقفل");
      if (v.estimate.clientId !== p.clientId) throw Validation("المقايسة لعميل تاني", [{ message: "CLIENT_MISMATCH" }]);
      await tx.project.update({ where: { id: p.id }, data: { acceptedVersionId: v.id, estimateId: v.estimate.id } });
      const planRows = await applyInitialPlan(tx, ctx.userId, p.id, v);
      const existingMilestones = await tx.paymentMilestone.count({ where: { projectId: p.id } });
      const milestones = existingMilestones ? 0 : await createMilestones(tx, p.id, v);
      await audit(tx, {
        actorId: ctx.userId,
        action: "project.plan",
        entityType: "Project",
        entityId: p.id,
        after: { versionId: v.id, planRows, milestones },
      });
      return { projectId: p.id, planRows, milestones };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw Conflict("PROJECT_EXISTS", "المقايسة دي اتعمل منها مشروع قبل كده");
    throw e;
  }
}
