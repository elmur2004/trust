/**
 * Estimates (docs/modules/03-estimates-boq.md, plan docs/plans/phase-2.md). Every write is one transaction:
 * lock the version (FOR UPDATE) → write → recomputeTotals (money.ts only) → bump editRevision → audit.
 * Lock order: Estimate → version → sibling versions (sorted id) → lines; sequences last. Never above READ COMMITTED.
 * DB triggers freeze IN_REVIEW / APPROVED_INTERNAL / sent versions; the service refuses earlier with clear errors.
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit, type AuditAction } from "@/lib/audit";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import { Conflict, isDomainError, Locked, NotFound, Validation } from "@/lib/errors";
import {
  bundleQty,
  D,
  estimateTotals,
  lineUnitPrice,
  percentsSumTo100,
  round4,
  sectionSubtotals,
  sum,
  ZERO,
  type Decimal,
  type DecimalLike,
} from "@/lib/money";
import { enqueue, getBoss } from "@/lib/jobs/enqueue";
import { nextNumber } from "@/lib/sequence";
import { addDays, asDbDate, dateOnly, todayCairo, workDateOf } from "@/lib/time";
import { cancelOpen, requestApproval } from "@/modules/approvals/service";
import { advanceStageInTx, clientEvent } from "@/modules/crm/service";
import { itemText } from "@/modules/catalog/item-text";
import { resolveItemCost } from "@/modules/catalog/resolve";
import { getSettings } from "@/modules/settings/service";
import { estimatePdfKey } from "@/pdf/keys";
import { assertPrepPaid } from "./prep";
import { contentHashOf, type SnapshotInput } from "./hash";
import { syncClientMaterials } from "./purchases/sync";
import {
  applyTakeoff,
  forgetApartment,
  itemRule,
  materialFor,
  MAX_MONEY,
  measuredLines,
  ruleOf,
  typedOver,
  zeroMeasured,
  type LineRule,
} from "./takeoff-core";
import type {
  AddLineInput,
  CreateInput,
  CustomLineInput,
  DecisionInput,
  HeaderInput,
  TemplateInput,
  UpdateLineInput,
} from "./schema";

type VersionRow = { id: string; estimateId: string; status: string; editRevision: number; versionNo: number };

async function lockVersion(tx: Tx, versionId: string): Promise<VersionRow> {
  const rows = await tx.$queryRaw<VersionRow[]>`
    SELECT "id", "estimateId", "status"::text AS "status", "editRevision", "versionNo"
    FROM "EstimateVersion" WHERE "id" = ${versionId} FOR UPDATE`;
  if (!rows[0]) throw NotFound("نسخة المقايسة");
  return rows[0];
}

/** A DRAFT version, locked; `expectedRevision` (editor) → 409 when someone else saved in between. */
export async function draftVersion(tx: Tx, versionId: string, expectedRevision?: number) {
  const v = await lockVersion(tx, versionId);
  if (v.status !== "DRAFT")
    throw Locked("المقايسة دي مش مسودة: رجّعها للتعديل أو اعمل نسخة جديدة", { status: v.status });
  if (expectedRevision !== undefined && expectedRevision !== v.editRevision)
    throw Conflict("STALE", "حد تاني عدّل المقايسة، حدّث الصفحة");
  return v;
}

async function versionOfLine(tx: Tx, lineId: string) {
  const l = await tx.estimateLine.findUnique({ where: { id: lineId }, select: { versionId: true } });
  if (!l) throw NotFound("البند");
  return l.versionId;
}

async function versionOfSection(tx: Tx, sectionId: string) {
  const s = await tx.estimateSection.findUnique({ where: { id: sectionId }, select: { versionId: true } });
  if (!s) throw NotFound("القسم");
  return s.versionId;
}

export const log = (
  tx: Tx,
  ctx: Ctx,
  action: AuditAction,
  entityType: string,
  entityId: string,
  before?: unknown,
  after?: unknown,
) => audit(tx, { actorId: ctx.userId, action, entityType, entityId, before, after });

// ───────────── totals ─────────────

/** Recomputes line totals, section subtotals and the header from stored line snapshots; bumps editRevision. */
export async function recomputeTotals(tx: Tx, versionId: string) {
  const v = await tx.estimateVersion.findUniqueOrThrow({
    where: { id: versionId },
    select: { supervisionPct: true, discountAmount: true, taxPct: true, superviseClientMaterials: true },
  });
  const lines = await tx.estimateLine.findMany({
    where: { versionId },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: {
      id: true,
      sectionId: true,
      qty: true,
      materialUnitCostSnapshot: true,
      laborUnitCostSnapshot: true,
      overrideUnitPrice: true,
      clientSuppliedMaterials: true,
      clientMaterialsCost: true,
      lineTotal: true,
    },
  });
  const t = estimateTotals(
    lines.map((l) => ({
      qty: l.qty,
      materialUnitCost: l.materialUnitCostSnapshot,
      laborUnitCost: l.laborUnitCostSnapshot,
      overrideUnitPrice: l.overrideUnitPrice,
      clientSuppliedMaterials: l.clientSuppliedMaterials,
    })),
    {
      supervisionPct: v.supervisionPct,
      discount: v.discountAmount,
      taxPct: v.taxPct,
      clientMaterials: sum(lines.map((l) => l.clientMaterialsCost)),
      superviseClientMaterials: v.superviseClientMaterials,
    },
  );
  const { lineTotals, ...header } = t;
  if ([...lineTotals, ...Object.values(header)].some((x) => x.abs().gte(MAX_MONEY)))
    throw Validation("الإجمالي أكبر من المسموح", [{ message: "TOTAL_TOO_LARGE" }]);
  for (const [i, l] of lines.entries())
    if (!l.lineTotal.eq(t.lineTotals[i]!))
      await tx.estimateLine.update({ where: { id: l.id }, data: { lineTotal: t.lineTotals[i]! } });
  const subs = sectionSubtotals(lines.map((l, i) => ({ sectionId: l.sectionId, lineTotal: t.lineTotals[i]! })));
  for (const s of await tx.estimateSection.findMany({ where: { versionId }, select: { id: true, subtotal: true } })) {
    const sub = subs.get(s.id) ?? ZERO;
    if (!s.subtotal.eq(sub)) await tx.estimateSection.update({ where: { id: s.id }, data: { subtotal: sub } });
  }
  if (t.grandTotal.isNegative()) throw Validation("الخصم أكبر من إجمالي المقايسة", [{ message: "DISCOUNT_TOO_LARGE" }]);
  await tx.estimateVersion.update({
    where: { id: versionId },
    data: {
      subtotalMaterials: t.subtotalMaterials,
      subtotalLabor: t.subtotalLabor,
      directCost: t.directCost,
      supervisionAmount: t.supervisionAmount,
      taxAmount: t.taxAmount,
      grandTotal: t.grandTotal,
      clientMaterialsTotal: t.clientMaterialsTotal,
      editRevision: { increment: 1 },
    },
  });
  return t;
}

// ───────────── line pricing ─────────────

type LineData = Omit<Prisma.EstimateLineUncheckedCreateInput, "versionId" | "sectionId" | "sortOrder" | "components">;
type ComponentData = Omit<Prisma.EstimateLineComponentUncheckedCreateInput, "lineId">;

/** Prices a catalog line now (region + date + contractor) and builds its BOM snapshot rows. */
export async function priceCatalogLine(
  tx: Tx,
  input: {
    catalogItemId: string;
    qty: DecimalLike;
    contractorId?: string | null;
    clientSuppliedMaterials?: boolean;
    /** What the line says now, when it is priced again. */
    text?: string;
  },
  at: { regionId: string; at: string },
): Promise<{ line: LineData; components: ComponentData[] }> {
  const item = await tx.catalogItem.findUnique({
    where: { id: input.catalogItemId },
    select: {
      nameAr: true,
      nameEn: true,
      descriptionAr: true,
      pricingMode: true,
      isActive: true,
      unit: { select: { code: true } },
    },
  });
  if (!item) throw NotFound("البند");
  if (!item.isActive) throw Validation("البند ده مؤرشف", [{ message: "INACTIVE_REFERENCE" }]);
  if (item.pricingMode === "FIXED" && input.clientSuppliedMaterials)
    throw Validation("البند المقطوع مينفعش العميل يورد خاماته", [{ message: "FIXED_CLIENT_SUPPLIED" }]);
  if (input.contractorId) {
    const c = await tx.contractor.findUnique({ where: { id: input.contractorId }, select: { isActive: true } });
    if (!c?.isActive) throw Validation("المقاول مؤرشف أو مش موجود", [{ message: "INACTIVE_REFERENCE" }]);
  }
  const cost = await resolveItemCost(tx, input.catalogItemId, {
    regionId: at.regionId,
    contractorId: input.contractorId,
    at: at.at,
  });
  if (!cost) throw NotFound("البند");
  const computed = lineUnitPrice({
    qty: input.qty,
    materialUnitCost: cost.materialUnitCost,
    laborUnitCost: cost.laborUnitCost,
    clientSuppliedMaterials: input.clientSuppliedMaterials,
  });
  return {
    line: {
      catalogItemId: input.catalogItemId,
      catalogItemRevision: cost.revision,
      descriptionSnapshotAr: itemText(item, input.text),
      descriptionSnapshotEn: item.nameEn,
      unitSnapshot: item.unit.code,
      pricingModeSnapshot: item.pricingMode,
      qty: D(input.qty),
      contractorId: input.contractorId ?? null,
      laborRateId: cost.labor.laborRateId,
      laborUnitCostSnapshot: cost.laborUnitCost,
      materialUnitCostSnapshot: cost.materialUnitCost,
      computedUnitPrice: computed,
      clientSuppliedMaterials: !!input.clientSuppliedMaterials,
      missingPrice: cost.missingPrice,
    },
    components: cost.components
      .filter((c) => !c.isOptional)
      .map((c) => {
        const unitPrice = c.unitPrice ?? ZERO;
        return {
          materialId: c.materialId,
          materialNameSnapshotAr: c.nameAr,
          unitSnapshot: c.unitCode,
          qtyPerUnit: c.qtyPerUnit,
          wastePct: c.wastePct,
          unitPriceSnapshot: unitPrice,
          materialPriceId: c.materialPriceId,
          ...materialFor(input.qty, { qtyPerUnit: c.qtyPerUnit, wastePct: c.wastePct, unitPrice }),
        };
      }),
  };
}

const NOT_EDITED = { overrideUnitPrice: null, overrideReason: null, overrideById: null };
/** A price edited on a template stands until its item is given another price of its own in the catalog. */
const officePriceStands = (
  l: { pricingModeSnapshot: LineData["pricingModeSnapshot"]; computedUnitPrice: Decimal },
  now: LineData,
) =>
  l.pricingModeSnapshot === now.pricingModeSnapshot &&
  (now.pricingModeSnapshot !== "FIXED" || l.computedUnitPrice.eq(String(now.computedUnitPrice)));

export async function nextLineOrder(tx: Tx, sectionId: string) {
  const last = await tx.estimateLine.findFirst({
    where: { sectionId },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  return (last?.sortOrder ?? -1) + 1;
}

export async function insertLine(
  tx: Tx,
  versionId: string,
  sectionId: string,
  priced: { line: LineData; components: ComponentData[] },
  extra: Partial<LineRule> & { clientNote?: string | null; basis?: string | null } = {},
) {
  return tx.estimateLine.create({
    data: {
      ...priced.line,
      ...extra,
      versionId,
      sectionId,
      sortOrder: await nextLineOrder(tx, sectionId),
      components: priced.components.length ? { create: priced.components } : undefined,
    } as Prisma.EstimateLineUncheckedCreateInput,
    select: { id: true },
  });
}

export async function versionPricing(tx: Tx, versionId: string) {
  const v = await tx.estimateVersion.findUniqueOrThrow({ where: { id: versionId }, select: { regionId: true } });
  return { regionId: v.regionId, at: todayCairo() };
}

// ───────────── create / copy / templates ─────────────

/** What of a re-priced copy is not what its source shows at today's prices, for the screen to say. */
export interface CopyNotes {
  /** Lines of an archived item (or one that can't be priced now): old costs kept. */
  keptOldPrices: number;
  /** Lines of a template whose edited price gave way to the new one of their item. */
  newPrices: number;
  /** Lines whose contractor is archived: priced at the general labour rate. */
  lostContractor: number;
}

/** What the office writes beside a line of any client, at a tap. */
const usualClientNote = async (tx: Tx) => (await getSettings(tx, ["estimate.materialsNote"]))["estimate.materialsNote"];

/** Copies the measured rooms and sheets; answers the id each sheet has in the copy. */
async function copyMeasures(tx: Tx, fromVersionId: string, toVersionId: string) {
  const rooms = await tx.estimateRoom.findMany({ where: { versionId: fromVersionId }, include: { openings: true } });
  const plain = rooms.filter((r) => !r.openings.length);
  if (plain.length)
    await tx.estimateRoom.createMany({
      data: plain.map(({ id: _id, openings: _o, ...x }) => ({ ...x, versionId: toVersionId })),
    });
  for (const { id: _id, openings, ...x } of rooms.filter((r) => r.openings.length))
    await tx.estimateRoom.create({
      data: {
        ...x,
        versionId: toVersionId,
        openings: { create: openings.map(({ id: _o, roomId: _r, ...o }) => o) },
      },
    });
  const ids = new Map<string, string>();
  for (const { id, rows, ...x } of await tx.estimateMeasureSheet.findMany({
    where: { versionId: fromVersionId },
    include: { rows: true },
  })) {
    const copy = await tx.estimateMeasureSheet.create({
      data: { ...x, versionId: toVersionId },
      select: { id: true },
    });
    if (rows.length)
      await tx.estimateMeasureRow.createMany({
        data: rows.map(({ id: _id, sheetId: _s, ...r }) => ({ ...r, sheetId: copy.id })),
      });
    ids.set(id, copy.id);
  }
  return ids;
}

/**
 * Copies sections, lines, components, rooms, measure sheets and terms. `reprice` re-resolves catalog lines: no
 * hand-edited price of a catalog line survives, also on the lines that can't be re-priced, unless they are
 * `officePrices`: a template's, agreed with no client (`officePriceStands`). `sameEstimate` (the next version) also
 * keeps what belongs to this client's own estimate: which line is which, where its figures came from, what they
 * bought for it. What is printed goes along only when asked for (never from one client's estimate to another's):
 * `photos`, and `clientNotes`, what is written to the client beside a line; the office's usual sentence there is
 * nobody's own, and always does.
 */
async function copyContent(
  tx: Tx,
  fromVersionId: string,
  toVersionId: string,
  reprice: { regionId: string; at: string } | null,
  {
    sameEstimate = false,
    photos = false,
    clientNotes = sameEstimate,
    officePrices = false,
  }: { sameEstimate?: boolean; photos?: boolean; clientNotes?: boolean; officePrices?: boolean } = {},
): Promise<CopyNotes> {
  const notes: CopyNotes = { keptOldPrices: 0, newPrices: 0, lostContractor: 0 };
  const usualNote = await usualClientNote(tx);
  const sheetIds = await copyMeasures(tx, fromVersionId, toVersionId);
  const sectionIds = new Map<string, string>();
  const sections = await tx.estimateSection.findMany({
    where: { versionId: fromVersionId },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: { lines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: { components: true } } },
  });
  for (const s of sections) {
    const ns = await tx.estimateSection.create({
      data: {
        versionId: toVersionId,
        titleAr: s.titleAr,
        titleEn: s.titleEn,
        categoryId: s.categoryId,
        sortOrder: s.sortOrder,
      },
    });
    sectionIds.set(s.id, ns.id);
    for (const l of s.lines) {
      const kept = {
        clientNote: clientNotes || l.clientNote === usualNote ? l.clientNote : null,
        ...ruleOf(l),
        measureSheetId: l.measureSheetId && sheetIds.get(l.measureSheetId)!,
        ...(sameEstimate
          ? {
              lineKey: l.lineKey ?? l.id,
              basis: l.basis,
              clientMaterialsCost: l.clientMaterialsCost,
              clientMaterialsFromPapers: l.clientMaterialsFromPapers,
            }
          : {}),
      };
      const edited = {
        overrideUnitPrice: l.overrideUnitPrice,
        overrideReason: l.overrideReason,
        overrideById: l.overrideById,
      };
      const fresh = !!reprice && !!l.catalogItemId && !officePrices;
      if (reprice && l.catalogItemId) {
        const contractor = l.contractorId
          ? await tx.contractor.findUnique({ where: { id: l.contractorId }, select: { isActive: true } })
          : null;
        const lost = !!l.contractorId && !contractor?.isActive;
        try {
          const priced = await priceCatalogLine(
            tx,
            {
              catalogItemId: l.catalogItemId,
              qty: l.qty,
              contractorId: lost ? null : l.contractorId,
              clientSuppliedMaterials: l.clientSuppliedMaterials,
              text: l.descriptionSnapshotAr,
            },
            reprice,
          );
          const stands = officePrices && officePriceStands(l, priced.line);
          const line = stands ? { ...priced.line, ...edited } : priced.line;
          await insertLine(tx, toVersionId, ns.id, { ...priced, line }, kept);
          if (officePrices && !stands && l.overrideUnitPrice) notes.newPrices++;
          if (lost) notes.lostContractor++;
          continue;
        } catch (e) {
          // archived item: keep the old costs (shown with its price-change flag)
          if (!isDomainError(e)) throw e;
          notes.keptOldPrices++;
        }
      }
      await tx.estimateLine.create({
        data: {
          versionId: toVersionId,
          sectionId: ns.id,
          catalogItemId: l.catalogItemId,
          catalogItemRevision: l.catalogItemRevision,
          descriptionSnapshotAr: l.descriptionSnapshotAr,
          descriptionSnapshotEn: l.descriptionSnapshotEn,
          unitSnapshot: l.unitSnapshot,
          pricingModeSnapshot: l.pricingModeSnapshot,
          qty: l.qty,
          contractorId: l.contractorId,
          laborRateId: l.laborRateId,
          laborUnitCostSnapshot: l.laborUnitCostSnapshot,
          materialUnitCostSnapshot: l.materialUnitCostSnapshot,
          computedUnitPrice: l.computedUnitPrice,
          ...(fresh ? {} : edited),
          lineTotal: l.lineTotal,
          clientSuppliedMaterials: l.clientSuppliedMaterials,
          missingPrice: l.missingPrice,
          sortOrder: l.sortOrder,
          ...kept,
          components: l.components.length
            ? {
                create: l.components.map((c) => ({
                  materialId: c.materialId,
                  materialNameSnapshotAr: c.materialNameSnapshotAr,
                  unitSnapshot: c.unitSnapshot,
                  qtyPerUnit: c.qtyPerUnit,
                  wastePct: c.wastePct,
                  unitPriceSnapshot: c.unitPriceSnapshot,
                  materialPriceId: c.materialPriceId,
                  totalQty: c.totalQty,
                  totalCost: c.totalCost,
                })),
              }
            : undefined,
        },
      });
    }
  }
  if (photos) {
    const rows = await tx.estimatePhoto.findMany({ where: { versionId: fromVersionId } });
    if (rows.length)
      await tx.estimatePhoto.createMany({
        data: rows.map(({ id: _id, ...x }) => ({
          ...x,
          versionId: toVersionId,
          sectionId: x.sectionId && sectionIds.get(x.sectionId)!,
        })),
      });
  }
  const terms = await tx.estimatePaymentTerm.findMany({
    where: { versionId: fromVersionId },
    orderBy: { sortOrder: "asc" },
  });
  if (terms.length)
    await tx.estimatePaymentTerm.createMany({
      data: terms.map((t) => ({ versionId: toVersionId, label: t.label, percent: t.percent, sortOrder: t.sortOrder })),
    });
  return notes;
}

const MEASURED_FROM = { sentAt: true, areaM2Snapshot: true } as const;
/** The area a version's lines were measured from: of its estimate, until it is sent with the one of that day. */
const areaOf = (v: { sentAt: Date | null; areaM2Snapshot: Decimal | null; estimate: { areaM2: Decimal | null } }) =>
  v.sentAt ? v.areaM2Snapshot : v.estimate.areaM2;

export async function createEstimate(ctx: Ctx, input: CreateInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction((tx) => createEstimateIn(tx, ctx, input), { timeout: 30_000 });
}

/**
 * `createEstimate` inside the caller's transaction. `fill` puts in it what a file holds (an Excel estimate's lines, a
 * take-off's rooms and sheets) before it is measured, added up and numbered.
 */
export async function createEstimateIn(
  tx: Tx,
  ctx: Ctx,
  input: CreateInput,
  fill?: (versionId: string) => Promise<void>,
) {
  const s = await getSettings(tx, [
    "estimate.defaultSupervisionPct",
    "estimate.defaultPaymentTerms",
    "estimate.defaultTerms",
  ]);
  const region = await tx.region.findUnique({ where: { id: input.regionId }, select: { isActive: true } });
  if (!region?.isActive) throw Validation("المنطقة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
  const sourceSelect = {
    id: true,
    supervisionPct: true,
    terms: true,
    notes: true,
    waterproofUpstand: true,
    ...MEASURED_FROM,
    estimate: { select: { kind: true, clientId: true, areaM2: true } },
  } as const;
  let source: Prisma.EstimateVersionGetPayload<{ select: typeof sourceSelect }> | null = null;
  if (input.from.kind !== "blank") {
    const v =
      input.from.kind === "template"
        ? await tx.estimateVersion.findFirst({
            where: { estimate: { id: input.from.templateId, kind: "TEMPLATE" } },
            orderBy: { versionNo: "desc" },
            select: sourceSelect,
          })
        : await tx.estimateVersion.findUnique({
            where: { id: input.from.versionId },
            select: sourceSelect,
          });
    if (!v) throw NotFound(input.from.kind === "template" ? "القالب" : "المقايسة");
    source = v;
  }
  if (input.clientId) {
    if (!(await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true } })))
      throw NotFound("العميل");
    await assertPrepPaid(tx, ctx, input.clientId);
  }
  const from = source?.estimate;
  const sameClient = from?.kind === "ESTIMATE" && !!from.clientId && from.clientId === input.clientId;
  const today = todayCairo();
  const est = await tx.estimate.create({
    data: {
      kind: "ESTIMATE",
      title: input.title,
      clientId: input.clientId ?? null,
      areaM2: input.areaM2 ? D(input.areaM2) : null,
      createdById: ctx.userId,
    },
  });
  const version = await tx.estimateVersion.create({
    data: {
      estimateId: est.id,
      versionNo: 1,
      regionId: input.regionId,
      priceListAsOf: asDbDate(today),
      supervisionPct: D(input.supervisionPct ?? source?.supervisionPct ?? s["estimate.defaultSupervisionPct"]),
      terms: source?.terms ?? s["estimate.defaultTerms"],
      notes: sameClient ? source!.notes : null,
      ...(source ? { waterproofUpstand: source.waterproofUpstand } : {}),
      createdById: ctx.userId,
    },
  });
  let notes: CopyNotes = { keptOldPrices: 0, newPrices: 0, lostContractor: 0 };
  let measuredBefore: Set<string> | undefined;
  if (source && from) {
    // what stands on a template is the office's own; what stands in an estimate is its client's, or of somebody who
    // had no name yet
    const template = from.kind === "TEMPLATE";
    const prices = { regionId: input.regionId, at: today };
    const unitArea = areaOf(source);
    notes = await copyContent(tx, source.id, version.id, prices, {
      photos: template,
      clientNotes: template || sameClient,
      officePrices: template,
    });
    if (input.unmeasured || !(template || sameClient))
      await forgetApartment(tx, version.id, { extras: !template, unitArea });
    else measuredBefore = await measuredLines(tx, version.id, { unitArea });
    if (input.unmeasured) await zeroMeasured(tx, version.id);
  } else if (s["estimate.defaultPaymentTerms"].length)
    await tx.estimatePaymentTerm.createMany({
      data: s["estimate.defaultPaymentTerms"].map((t, i) => ({
        versionId: version.id,
        label: t.label,
        percent: D(t.percent),
        sortOrder: i,
      })),
    });
  await fill?.(version.id);
  if (source) await applyTakeoff(tx, version.id, measuredBefore); // the area and what was filled in are this one's own
  await recomputeTotals(tx, version.id);
  await log(tx, ctx, "estimate.create", "Estimate", est.id, null, { from: input.from, title: input.title });
  if (input.clientId)
    await clientEvent(tx, {
      clientId: input.clientId,
      type: "estimate",
      body: input.title,
      data: { estimateId: est.id },
      actorId: ctx.userId,
    });
  const year = workDateOf(new Date()).slice(0, 4);
  const number = await nextNumber(tx, `ESTIMATE-${year}`, `EST-${year}-`);
  await tx.estimate.update({ where: { id: est.id }, data: { number } });
  const linked = await tx.estimateLine.count({ where: { versionId: version.id, takeoffMeasure: { not: null } } });
  return { estimateId: est.id, versionId: version.id, versionNo: 1, number, linked, ...notes };
}

export async function saveAsTemplate(ctx: Ctx, input: TemplateInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(
    async (tx) => {
      const v = await tx.estimateVersion.findUnique({
        where: { id: input.versionId },
        select: {
          regionId: true,
          supervisionPct: true,
          terms: true,
          priceListAsOf: true,
          waterproofUpstand: true,
          ...MEASURED_FROM,
          estimate: { select: { kind: true, areaM2: true } },
        },
      });
      if (!v) throw NotFound("المقايسة");
      const t = await tx.estimate.create({ data: { kind: "TEMPLATE", title: input.title, createdById: ctx.userId } });
      const tv = await tx.estimateVersion.create({
        data: {
          estimateId: t.id,
          versionNo: 1,
          regionId: v.regionId,
          priceListAsOf: v.priceListAsOf,
          supervisionPct: v.supervisionPct,
          terms: v.terms,
          waterproofUpstand: v.waterproofUpstand,
          createdById: ctx.userId,
        },
      });
      // a template is for any client: nothing written to one goes in it, and one apartment's sizes only when somebody
      // says it is a typical one
      const template = v.estimate.kind === "TEMPLATE";
      await copyContent(tx, input.versionId, tv.id, null, { clientNotes: template });
      if (!template && !input.keepRooms) await forgetApartment(tx, tv.id, { extras: true, unitArea: areaOf(v) });
      // nor a price agreed with one client: its catalog lines are priced when the template is used
      if (!template)
        await tx.estimateLine.updateMany({
          where: { versionId: tv.id, catalogItemId: { not: null } },
          data: NOT_EDITED,
        });
      await recomputeTotals(tx, tv.id);
      await log(tx, ctx, "estimate.template.save", "Estimate", t.id, null, {
        fromVersionId: input.versionId,
        title: input.title,
      });
      return { templateId: t.id, versionId: tv.id };
    },
    { timeout: 30_000 },
  );
}

export async function deleteTemplate(ctx: Ctx, templateId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const t = await tx.estimate.findUnique({ where: { id: templateId }, select: { kind: true, title: true } });
    if (!t || t.kind !== "TEMPLATE") throw NotFound("القالب");
    await tx.estimateVersion.deleteMany({ where: { estimateId: templateId } });
    await tx.estimate.delete({ where: { id: templateId } });
    await log(tx, ctx, "estimate.template.delete", "Estimate", templateId, t, null);
    return { ok: true };
  });
}

// ───────────── header ─────────────

const wasSent = async (tx: Tx, estimateId: string) =>
  (await tx.estimateVersion.count({ where: { estimateId, sentAt: { not: null } } })) > 0;

/** A client is given to an estimate only while no project was made from it. */
async function assertNoProject(tx: Tx, estimateId: string) {
  const n = await tx.project.count({ where: { OR: [{ estimateId }, { acceptedVersion: { estimateId } }] } });
  if (n) throw Conflict("PROJECT_EXISTS", "في مشروع على المقايسة دي");
}

/** Holds pictures, measured rooms or sheets, materials, notes, a discount or prices for the client it was made for. */
async function isMadeForClient(tx: Tx, estimateId: string) {
  const version = { estimateId };
  const theirs = {
    OR: [
      { clientMaterialsCost: { gt: 0 } },
      // (a line without a note is not one with another note: SQL leaves it out)
      { clientNote: { not: await usualClientNote(tx) } },
      { overrideUnitPrice: { not: null } },
    ],
  };
  const found = [
    await tx.estimateVersion.findFirst({ where: { ...version, discountAmount: { gt: 0 } }, select: { id: true } }),
    await tx.estimatePhoto.findFirst({ where: { version }, select: { id: true } }),
    await tx.estimateRoom.findFirst({ where: { version }, select: { id: true } }),
    await tx.estimateMeasureRow.findFirst({ where: { sheet: { version } }, select: { id: true } }),
    await tx.estimateLine.findFirst({ where: { version, ...theirs }, select: { id: true } }),
  ];
  return found.some(Boolean);
}

export async function updateHeader(ctx: Ctx, input: HeaderInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    // lock order Estimate → version (as sendVersion / recordClientDecision) when the estimate row changes too
    const touchesEstimate = input.title !== undefined || input.clientId !== undefined || input.areaM2 !== undefined;
    if (touchesEstimate) {
      const head = await tx.estimateVersion.findUnique({
        where: { id: input.versionId },
        select: { estimateId: true },
      });
      if (!head) throw NotFound("نسخة المقايسة");
      await tx.$queryRaw`SELECT "id" FROM "Estimate" WHERE "id" = ${head.estimateId} FOR UPDATE`;
    }
    const v = await draftVersion(tx, input.versionId, input.expectedRevision);
    const est = await tx.estimate.findUniqueOrThrow({
      where: { id: v.estimateId },
      select: { kind: true, title: true, clientId: true, areaM2: true },
    });
    const before = await tx.estimateVersion.findUniqueOrThrow({
      where: { id: v.id },
      select: {
        supervisionPct: true,
        discountAmount: true,
        discountReason: true,
        discountReasonOnPdf: true,
        superviseClientMaterials: true,
        regionId: true,
        validUntil: true,
      },
    });
    const { notes } = await tx.estimateVersion.findUniqueOrThrow({ where: { id: v.id }, select: { notes: true } });
    const sameNotes = !!notes && (input.notes === undefined || input.notes === notes);
    const clientChanged = input.clientId !== undefined && (input.clientId ?? null) !== est.clientId;
    // the client lives on the estimate, not on the version: what was sent to one client can't move to another
    if (clientChanged && est.clientId && (await wasSent(tx, v.estimateId)))
      throw Conflict("CLIENT_ALREADY_SENT", "المقايسة اتبعتت للعميل ده؛ لو لعميل تاني انسخها لمقايسة جديدة");
    if (clientChanged && !est.clientId) await assertNoProject(tx, v.estimateId);
    // the papers are what this client bought: they do not become somebody else's
    if (clientChanged && est.clientId && (await tx.clientPurchase.count({ where: { estimateId: v.estimateId } })))
      throw Conflict("ESTIMATE_HAS_PURCHASES", "على المقايسة دي مشتريات للعميل الحالي: امسحها الأول أو انسخ المقايسة");
    // it may go to the next client once somebody says it is theirs; left without one, nobody would be asked again
    const sure = input.keepWork && input.clientId;
    if (clientChanged && est.clientId && !sure && (sameNotes || (await isMadeForClient(tx, v.estimateId))))
      throw Conflict("CLIENT_WORK_STAYS", "في المقايسة شغل اتعمل للعميل الحالي");
    if (clientChanged && input.clientId) {
      if (est.kind === "TEMPLATE") throw Validation("القالب مالوش عميل", [{ message: "TEMPLATE_NO_CLIENT" }]);
      if (!(await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true } })))
        throw NotFound("العميل");
      await assertPrepPaid(tx, ctx, input.clientId);
    }
    if (
      input.validUntil &&
      input.validUntil < todayCairo() &&
      input.validUntil !== (before.validUntil ? dateOnly(before.validUntil) : null)
    )
      throw Validation("تاريخ الصلاحية فات", [{ message: "VALID_UNTIL_PAST" }]);
    const discount = input.discountAmount !== undefined ? D(input.discountAmount) : before.discountAmount;
    const reason = input.discountReason !== undefined ? (input.discountReason ?? null) : before.discountReason;
    const onPdf = discount.gt(0) && (input.discountReasonOnPdf ?? before.discountReasonOnPdf);
    if (discount.gt(0) && !reason) throw Validation("اكتب سبب الخصم", [{ message: "DISCOUNT_REASON_REQUIRED" }]);
    if (input.regionId) {
      const r = await tx.region.findUnique({ where: { id: input.regionId }, select: { isActive: true } });
      if (!r?.isActive && input.regionId !== before.regionId)
        throw Validation("المنطقة مؤرشفة أو مش موجودة", [{ message: "INACTIVE_REFERENCE" }]);
    }
    await tx.estimateVersion.update({
      where: { id: v.id },
      data: {
        ...(input.regionId ? { regionId: input.regionId } : {}),
        ...(input.supervisionPct !== undefined ? { supervisionPct: D(input.supervisionPct) } : {}),
        ...(input.superviseClientMaterials !== undefined
          ? { superviseClientMaterials: input.superviseClientMaterials }
          : {}),
        discountAmount: discount,
        discountReason: discount.gt(0) ? reason : null,
        discountReasonOnPdf: onPdf,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
        ...(input.validUntil !== undefined ? { validUntil: input.validUntil ? asDbDate(input.validUntil) : null } : {}),
      },
    });
    const measuredBefore = input.areaM2 !== undefined ? await measuredLines(tx, v.id) : null;
    if (touchesEstimate)
      await tx.estimate.update({
        where: { id: v.estimateId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.clientId !== undefined ? { clientId: input.clientId ?? null } : {}),
          ...(input.areaM2 !== undefined ? { areaM2: input.areaM2 ? D(input.areaM2) : null } : {}),
        },
      });
    if (measuredBefore) await applyTakeoff(tx, v.id, measuredBefore); // lines measured from the whole area
    await recomputeTotals(tx, v.id);
    if (clientChanged) {
      if (input.clientId)
        await clientEvent(tx, {
          clientId: input.clientId,
          type: "estimate",
          body: input.title ?? est.title,
          data: { estimateId: v.estimateId },
          actorId: ctx.userId,
        });
      await log(
        tx,
        ctx,
        "estimate.edit",
        "Estimate",
        v.estimateId,
        { clientId: est.clientId },
        { clientId: input.clientId ?? null, ...(input.keepWork ? { keptWork: true } : {}) },
      );
    }
    const moneyChanged =
      (input.supervisionPct !== undefined && !D(input.supervisionPct).eq(before.supervisionPct)) ||
      !discount.eq(before.discountAmount) ||
      onPdf !== before.discountReasonOnPdf ||
      (input.superviseClientMaterials ?? before.superviseClientMaterials) !== before.superviseClientMaterials;
    if (moneyChanged)
      await log(tx, ctx, "estimate.edit", "EstimateVersion", v.id, before, {
        supervisionPct: input.supervisionPct ?? before.supervisionPct,
        discountAmount: discount,
        discountReason: reason,
        discountReasonOnPdf: onPdf,
        superviseClientMaterials: input.superviseClientMaterials ?? before.superviseClientMaterials,
      });
    return { versionId: v.id };
  });
}

/**
 * The client of an estimate that is past its draft (sent, accepted …) and has none: set once, and only while no
 * project was made from it. Drafts change their client through `updateHeader`.
 */
export async function setEstimateClient(ctx: Ctx, input: { estimateId: string; clientId: string }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Estimate" WHERE "id" = ${input.estimateId} FOR UPDATE`;
    const est = await tx.estimate.findUnique({
      where: { id: input.estimateId },
      select: {
        kind: true,
        clientId: true,
        title: true,
        versions: { select: { id: true, status: true } },
      },
    });
    if (!est) throw NotFound("المقايسة");
    if (est.kind === "TEMPLATE") throw Validation("القالب مالوش عميل", [{ message: "TEMPLATE_NO_CLIENT" }]);
    if (est.clientId) throw Conflict("CLIENT_ALREADY_SET", "المقايسة ليها عميل بالفعل");
    await assertNoProject(tx, input.estimateId);
    if (!(await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true } })))
      throw NotFound("العميل");
    await assertPrepPaid(tx, ctx, input.clientId);
    await tx.estimate.update({ where: { id: input.estimateId }, data: { clientId: input.clientId } });
    await clientEvent(tx, {
      clientId: input.clientId,
      type: "estimate",
      body: est.title,
      data: { estimateId: input.estimateId },
      actorId: ctx.userId,
    });
    // the pipeline catches up with what already happened to this estimate
    const accepted = est.versions.find((v) => v.status === "ACCEPTED");
    const sent = accepted ?? est.versions.find((v) => v.status === "SENT");
    if (sent)
      await advanceStageInTx(tx, {
        clientId: input.clientId,
        to: accepted ? "CONTRACT" : "ESTIMATE",
        event: accepted ? "estimate.accepted" : "estimate.sent",
        entityType: "EstimateVersion",
        entityId: sent.id,
        actorId: ctx.userId,
      });
    await log(tx, ctx, "estimate.edit", "Estimate", input.estimateId, { clientId: null }, { clientId: input.clientId });
    return { estimateId: input.estimateId };
  });
}

// ───────────── sections ─────────────

export async function addSection(ctx: Ctx, input: { versionId: string; titleAr: string; categoryId?: string | null }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    const last = await tx.estimateSection.findFirst({
      where: { versionId: v.id },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const s = await tx.estimateSection.create({
      data: {
        versionId: v.id,
        titleAr: input.titleAr,
        categoryId: input.categoryId ?? null,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
    await recomputeTotals(tx, v.id);
    return { sectionId: s.id };
  });
}

export async function addSectionsFromCategories(ctx: Ctx, input: { versionId: string; categoryIds: string[] }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    const cats = await tx.itemCategory.findMany({
      where: { id: { in: input.categoryIds } },
      orderBy: [{ sortOrder: "asc" }, { nameAr: "asc" }],
    });
    const existing = new Set(
      (await tx.estimateSection.findMany({ where: { versionId: v.id }, select: { categoryId: true } })).map(
        (s) => s.categoryId,
      ),
    );
    const last = await tx.estimateSection.findFirst({
      where: { versionId: v.id },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    let order = (last?.sortOrder ?? -1) + 1;
    for (const c of cats.filter((c) => !existing.has(c.id)))
      await tx.estimateSection.create({
        data: { versionId: v.id, titleAr: c.nameAr, titleEn: c.nameEn, categoryId: c.id, sortOrder: order++ },
      });
    await recomputeTotals(tx, v.id);
    return { added: cats.length };
  });
}

export async function renameSection(ctx: Ctx, input: { sectionId: string; titleAr: string }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfSection(tx, input.sectionId));
    await tx.estimateSection.update({ where: { id: input.sectionId }, data: { titleAr: input.titleAr } });
    await recomputeTotals(tx, v.id);
    return { ok: true };
  });
}

export async function reorderSections(ctx: Ctx, input: { versionId: string; sectionIds: string[] }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    const ids = new Set(
      (await tx.estimateSection.findMany({ where: { versionId: v.id }, select: { id: true } })).map((s) => s.id),
    );
    if (input.sectionIds.length !== ids.size || input.sectionIds.some((id) => !ids.has(id)))
      throw Validation("ترتيب الأقسام ناقص", [{ message: "VALIDATION" }]);
    for (const [i, id] of input.sectionIds.entries())
      await tx.estimateSection.update({ where: { id }, data: { sortOrder: i } });
    await recomputeTotals(tx, v.id);
    return { ok: true };
  });
}

export async function deleteSection(ctx: Ctx, sectionId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfSection(tx, sectionId));
    await tx.estimateSection.delete({ where: { id: sectionId } }); // cascades its lines (draft only)
    await recomputeTotals(tx, v.id);
    return { ok: true };
  });
}

// ───────────── lines ─────────────

export async function addLine(ctx: Ctx, input: AddLineInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    if ((await versionOfSection(tx, input.sectionId)) !== v.id)
      throw Validation("القسم مش في المقايسة دي", [{ message: "VALIDATION" }]);
    // no quantity typed: the item's usual take-off measures it from the rooms
    const rule = await itemRule(tx, v.id, input.catalogItemId);
    const qty = input.qty ?? rule.qty;
    if (!qty) throw Validation("اكتب الكمية", [{ message: "QTY_POSITIVE" }]);
    const priced = await priceCatalogLine(tx, { ...input, qty }, await versionPricing(tx, v.id));
    const line = await insertLine(tx, v.id, input.sectionId, priced, {
      ...rule.data,
      ...(input.qty && rule.data ? (await typedOver(tx, v.id))(rule.data) : {}),
    });
    await recomputeTotals(tx, v.id);
    return { lineId: line.id, bundles: await bundleSuggestions(tx, v.id, line.id) };
  });
}

export async function addCustomLine(ctx: Ctx, input: CustomLineInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    if ((await versionOfSection(tx, input.sectionId)) !== v.id)
      throw Validation("القسم مش في المقايسة دي", [{ message: "VALIDATION" }]);
    const unit = await tx.unit.findUnique({ where: { code: input.unitCode }, select: { code: true } });
    if (!unit) throw Validation("الوحدة مش موجودة", [{ message: "IMPORT_UNKNOWN_UNIT" }]);
    const line = await tx.estimateLine.create({
      data: {
        versionId: v.id,
        sectionId: input.sectionId,
        descriptionSnapshotAr: input.descriptionAr,
        unitSnapshot: unit.code,
        pricingModeSnapshot: "FIXED",
        qty: D(input.qty),
        overrideUnitPrice: round4(input.unitPrice),
        overrideReason: input.reason,
        overrideById: ctx.userId,
        sortOrder: await nextLineOrder(tx, input.sectionId),
      },
    });
    await recomputeTotals(tx, v.id);
    await log(tx, ctx, "estimate.price.override", "EstimateLine", line.id, null, {
      custom: true,
      unitPrice: input.unitPrice,
      reason: input.reason,
    });
    return { lineId: line.id };
  });
}

/** qty / contractor / client-supplied change → re-price labour or materials of THIS line only; section move. */
export async function updateLine(ctx: Ctx, input: UpdateLineInput) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, input.lineId));
    const l = await tx.estimateLine.findUniqueOrThrow({ where: { id: input.lineId }, include: { components: true } });
    if (input.sectionId && input.sectionId !== l.sectionId && (await versionOfSection(tx, input.sectionId)) !== v.id)
      throw Validation("القسم مش في المقايسة دي", [{ message: "VALIDATION" }]);
    const qty = input.qty !== undefined ? D(input.qty) : l.qty;
    // a line moved to another section goes to its end
    const moved =
      input.sectionId && input.sectionId !== l.sectionId
        ? { sectionId: input.sectionId, sortOrder: await nextLineOrder(tx, input.sectionId) }
        : {};
    const contractorChanged = input.contractorId !== undefined && (input.contractorId ?? null) !== l.contractorId;
    const supplyChanged =
      input.clientSuppliedMaterials !== undefined && input.clientSuppliedMaterials !== l.clientSuppliedMaterials;
    if (!l.catalogItemId && (contractorChanged || supplyChanged))
      throw Validation("البند الحر مالوش مقاول ولا خامات", [{ message: "CUSTOM_LINE_FIXED" }]);
    const typed = input.qty !== undefined ? (await typedOver(tx, v.id))(l) : {};
    if (l.catalogItemId && (contractorChanged || supplyChanged)) {
      const priced = await priceCatalogLine(
        tx,
        {
          catalogItemId: l.catalogItemId,
          qty,
          contractorId: input.contractorId !== undefined ? input.contractorId : l.contractorId,
          clientSuppliedMaterials: input.clientSuppliedMaterials ?? l.clientSuppliedMaterials,
          text: l.descriptionSnapshotAr,
        },
        await versionPricing(tx, v.id),
      );
      await tx.estimateLineComponent.deleteMany({ where: { lineId: l.id } });
      await tx.estimateLine.update({
        where: { id: l.id },
        data: {
          ...priced.line,
          ...moved,
          ...typed,
          components: priced.components.length ? { create: priced.components } : undefined,
        } as Prisma.EstimateLineUncheckedUpdateInput,
      });
    } else {
      await tx.estimateLine.update({
        where: { id: l.id },
        data: { qty, ...moved, ...typed },
      });
      if (input.qty !== undefined)
        for (const c of l.components)
          await tx.estimateLineComponent.update({
            where: { id: c.id },
            data: materialFor(qty, {
              qtyPerUnit: c.qtyPerUnit,
              wastePct: c.wastePct,
              unitPrice: c.unitPriceSnapshot,
            }),
          });
    }
    await recomputeTotals(tx, v.id);
    return { lineId: l.id };
  });
}

/** Paste a column of quantities: one transaction for all rows. */
export async function setQuantities(ctx: Ctx, input: { versionId: string; rows: { lineId: string; qty: string }[] }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    const lines = await tx.estimateLine.findMany({
      where: { versionId: v.id, id: { in: input.rows.map((r) => r.lineId) } },
      include: { components: true },
    });
    if (lines.length !== new Set(input.rows.map((r) => r.lineId)).size) throw NotFound("البند");
    const byId = new Map(lines.map((l) => [l.id, l]));
    const typed = await typedOver(tx, v.id);
    for (const r of input.rows) {
      const l = byId.get(r.lineId)!;
      const qty = D(r.qty);
      if (qty.isZero()) throw Validation("الكمية لازم تكون أكبر من صفر", [{ message: "QTY_POSITIVE" }]);
      await tx.estimateLine.update({
        where: { id: l.id },
        data: { qty, ...typed(l) },
      });
      for (const c of l.components)
        await tx.estimateLineComponent.update({
          where: { id: c.id },
          data: materialFor(qty, { qtyPerUnit: c.qtyPerUnit, wastePct: c.wastePct, unitPrice: c.unitPriceSnapshot }),
        });
    }
    await recomputeTotals(tx, v.id);
    return { updated: input.rows.length };
  });
}

export async function deleteLine(ctx: Ctx, lineId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, lineId));
    await tx.estimateLine.delete({ where: { id: lineId } });
    await recomputeTotals(tx, v.id);
    return { ok: true };
  });
}

/** Lines the rooms gave no quantity: they don't exist in this apartment. */
export async function removeZeroLines(ctx: Ctx, versionId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, versionId);
    const { count } = await tx.estimateLine.deleteMany({ where: { versionId: v.id, qty: 0 } });
    await recomputeTotals(tx, v.id);
    return { removed: count };
  });
}

export async function duplicateLine(ctx: Ctx, lineId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, lineId));
    const l = await tx.estimateLine.findUniqueOrThrow({ where: { id: lineId }, include: { components: true } });
    const { id: _id, components, versionId: _v, sortOrder: _s, ...rest } = l;
    const copy = await tx.estimateLine.create({
      data: {
        ...rest,
        // another line: neither the same line of the older versions, nor bought twice by the client
        lineKey: null,
        clientMaterialsCost: 0,
        versionId: v.id,
        sortOrder: await nextLineOrder(tx, l.sectionId),
        components: components.length
          ? {
              create: components.map((c) => ({
                materialId: c.materialId,
                materialNameSnapshotAr: c.materialNameSnapshotAr,
                unitSnapshot: c.unitSnapshot,
                qtyPerUnit: c.qtyPerUnit,
                wastePct: c.wastePct,
                unitPriceSnapshot: c.unitPriceSnapshot,
                materialPriceId: c.materialPriceId,
                totalQty: c.totalQty,
                totalCost: c.totalCost,
              })),
            }
          : undefined,
      } as Prisma.EstimateLineUncheckedCreateInput,
    });
    await recomputeTotals(tx, v.id);
    return { lineId: copy.id };
  });
}

export async function overrideLinePrice(ctx: Ctx, input: { lineId: string; unitPrice: string; reason: string }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, input.lineId));
    // typed on a template, a price stands until its item has another one than today's
    if (await isTemplate(tx, v.estimateId)) await repriceLines(tx, v, { id: input.lineId });
    const before = await tx.estimateLine.findUniqueOrThrow({
      where: { id: input.lineId },
      select: { computedUnitPrice: true, overrideUnitPrice: true, overrideReason: true },
    });
    await tx.estimateLine.update({
      where: { id: input.lineId },
      data: { overrideUnitPrice: round4(input.unitPrice), overrideReason: input.reason, overrideById: ctx.userId },
    });
    await recomputeTotals(tx, v.id);
    await log(tx, ctx, "estimate.price.override", "EstimateLine", input.lineId, before, {
      unitPrice: input.unitPrice,
      reason: input.reason,
    });
    return { lineId: input.lineId };
  });
}

/** The line's client-facing note ("ملاحظات" column of the client PDF); empty clears it. */
export async function setLineClientNote(ctx: Ctx, input: { lineId: string; note: string | null }) {
  assertCan(ctx, "estimate.edit");
  const note = input.note?.trim() ? input.note.trim().slice(0, 300) : null;
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, input.lineId));
    const before = await tx.estimateLine.findUniqueOrThrow({
      where: { id: input.lineId },
      select: { clientNote: true },
    });
    await tx.estimateLine.update({ where: { id: input.lineId }, data: { clientNote: note } });
    // a note is content (printed for the client): other open editors must see a stale revision
    await tx.estimateVersion.update({ where: { id: v.id }, data: { editRevision: { increment: 1 } } });
    await log(tx, ctx, "estimate.edit", "EstimateLine", input.lineId, before, { clientNote: note });
    return { lineId: input.lineId };
  });
}

/** Where the line's quantity or price came from: internal, shown when versions are compared. */
export async function setLineBasis(ctx: Ctx, input: { lineId: string; basis?: string | null }) {
  assertCan(ctx, "estimate.edit");
  const basis = input.basis?.trim() ? input.basis.trim() : null;
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, input.lineId));
    const before = await tx.estimateLine.findUniqueOrThrow({ where: { id: input.lineId }, select: { basis: true } });
    await tx.estimateLine.update({ where: { id: input.lineId }, data: { basis } });
    await tx.estimateVersion.update({ where: { id: v.id }, data: { editRevision: { increment: 1 } } });
    await log(tx, ctx, "estimate.edit", "EstimateLine", input.lineId, before, { basis });
    return { lineId: input.lineId };
  });
}

export async function clearOverride(ctx: Ctx, lineId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, lineId));
    const l = await tx.estimateLine.findUniqueOrThrow({
      where: { id: lineId },
      select: { catalogItemId: true, overrideUnitPrice: true },
    });
    if (!l.catalogItemId) throw Validation("البند الحر لازم يفضل له سعر", [{ message: "CUSTOM_NEEDS_PRICE" }]);
    await tx.estimateLine.update({
      where: { id: lineId },
      data: { overrideUnitPrice: null, overrideReason: null, overrideById: null },
    });
    await recomputeTotals(tx, v.id);
    await log(
      tx,
      ctx,
      "estimate.price.override",
      "EstimateLine",
      lineId,
      { unitPrice: l.overrideUnitPrice },
      { unitPrice: null },
    );
    return { lineId };
  });
}

// ───────────── bundles ("بند بياخد معاه") ─────────────

async function bundleSuggestions(tx: Tx, versionId: string, lineId: string) {
  const l = await tx.estimateLine.findUnique({ where: { id: lineId }, select: { catalogItemId: true, qty: true } });
  if (!l?.catalogItemId) return [];
  const present = new Set(
    (
      await tx.estimateLine.findMany({
        where: { versionId, catalogItemId: { not: null } },
        select: { catalogItemId: true },
      })
    ).map((x) => x.catalogItemId),
  );
  const kids = await tx.itemBundle.findMany({
    where: { parentItemId: l.catalogItemId, child: { isActive: true } },
    select: { qtyRatio: true, child: { select: { id: true, nameAr: true, unit: { select: { nameAr: true } } } } },
  });
  return kids
    .filter((k) => !present.has(k.child.id))
    .map((k) => ({
      itemId: k.child.id,
      nameAr: k.child.nameAr,
      unitName: k.child.unit.nameAr,
      qty: bundleQty(l.qty, k.qtyRatio).toString(),
    }));
}

export async function suggestBundles(ctx: Ctx, lineId: string) {
  assertCan(ctx, "estimate.edit");
  const versionId = await versionOfLine(db as unknown as Tx, lineId);
  return bundleSuggestions(db as unknown as Tx, versionId, lineId);
}

export async function addBundle(ctx: Ctx, input: { lineId: string; childItemIds: string[] }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, await versionOfLine(tx, input.lineId));
    const parent = await tx.estimateLine.findUniqueOrThrow({
      where: { id: input.lineId },
      select: { sectionId: true },
    });
    const wanted = new Set(input.childItemIds);
    const pricing = await versionPricing(tx, v.id);
    const typed = await typedOver(tx, v.id);
    let added = 0;
    for (const s of await bundleSuggestions(tx, v.id, input.lineId)) {
      // measured from the rooms when the related item says how, else by its ratio to this line
      const rule = await itemRule(tx, v.id, s.itemId);
      const qty = rule.qty ?? s.qty;
      if (!wanted.has(s.itemId) || D(qty).isZero()) continue;
      await insertLine(
        tx,
        v.id,
        parent.sectionId,
        await priceCatalogLine(tx, { catalogItemId: s.itemId, qty }, pricing),
        // rooms that give it nothing would take the quantity it was asked for with
        { ...rule.data, ...(rule.data && !rule.qty ? typed(rule.data) : {}) },
      );
      added++;
    }
    await recomputeTotals(tx, v.id);
    return { added };
  });
}

// ───────────── price drift / refresh (drafts only) ─────────────

export interface DriftRow {
  lineId: string;
  description: string;
  oldUnitPrice: string;
  newUnitPrice: string;
}

/** Lines whose price sources changed since they were priced (never re-prices on its own). */
export async function getDrift(ctx: Ctx, versionId: string): Promise<DriftRow[]> {
  // drift rows carry computed (cost) prices: editors only
  assertCan(ctx, "estimate.edit");
  const v = await db.estimateVersion.findUnique({ where: { id: versionId }, select: { status: true, regionId: true } });
  if (!v || v.status !== "DRAFT") return [];
  const lines = await db.estimateLine.findMany({
    where: { versionId, catalogItemId: { not: null } },
    include: { components: { select: { materialId: true, materialPriceId: true } } },
  });
  const out: DriftRow[] = [];
  const at = todayCairo();
  for (const l of lines) {
    const c = await resolveItemCost(db, l.catalogItemId!, { regionId: v.regionId, contractorId: l.contractorId, at });
    if (!c) continue;
    const priceIds = (xs: { materialId: string; materialPriceId: string | null }[]) =>
      xs
        .map((x) => `${x.materialId}:${x.materialPriceId ?? ""}`)
        .sort()
        .join(",");
    const changed =
      c.revision !== l.catalogItemRevision ||
      c.labor.laborRateId !== l.laborRateId ||
      priceIds(c.components.filter((x) => !x.isOptional)) !== priceIds(l.components) ||
      !c.materialUnitCost.eq(l.materialUnitCostSnapshot) ||
      !c.laborUnitCost.eq(l.laborUnitCostSnapshot);
    if (changed)
      out.push({
        lineId: l.id,
        description: l.descriptionSnapshotAr,
        oldUnitPrice: l.computedUnitPrice.toFixed(4),
        newUnitPrice: lineUnitPrice({
          qty: l.qty,
          materialUnitCost: c.materialUnitCost,
          laborUnitCost: c.laborUnitCost,
          clientSuppliedMaterials: l.clientSuppliedMaterials,
        }).toFixed(4),
      });
  }
  return out;
}

const isTemplate = async (tx: Tx, estimateId: string) =>
  (await tx.estimate.findUniqueOrThrow({ where: { id: estimateId }, select: { kind: true } })).kind === "TEMPLATE";

/** Takes catalog lines to today's prices. Overrides stay; a template's only while they stand, and `gone` has the rest. */
async function repriceLines(tx: Tx, v: { id: string; estimateId: string }, where: Prisma.EstimateLineWhereInput = {}) {
  const template = await isTemplate(tx, v.estimateId);
  const pricing = await versionPricing(tx, v.id);
  const lines = await tx.estimateLine.findMany({ where: { ...where, versionId: v.id, catalogItemId: { not: null } } });
  const gone: { lineId: string; unitPrice: Decimal; reason: string | null }[] = [];
  let refreshed = 0;
  for (const l of lines) {
    let priced;
    try {
      priced = await priceCatalogLine(
        tx,
        {
          catalogItemId: l.catalogItemId!,
          qty: l.qty,
          contractorId: l.contractorId,
          clientSuppliedMaterials: l.clientSuppliedMaterials,
          text: l.descriptionSnapshotAr,
        },
        pricing,
      );
    } catch (e) {
      if (!isDomainError(e)) throw e;
      continue; // archived item or contractor: keep the old snapshot
    }
    const drops = template && !officePriceStands(l, priced.line);
    if (drops && l.overrideUnitPrice)
      gone.push({ lineId: l.id, unitPrice: l.overrideUnitPrice, reason: l.overrideReason });
    await tx.estimateLineComponent.deleteMany({ where: { lineId: l.id } });
    await tx.estimateLine.update({
      where: { id: l.id },
      data: {
        ...priced.line,
        ...(drops ? NOT_EDITED : {}),
        components: priced.components.length ? { create: priced.components } : undefined,
      } as Prisma.EstimateLineUncheckedUpdateInput,
    });
    refreshed++;
  }
  return { refreshed, gone, at: pricing.at };
}

/** Re-prices catalog lines at today's prices (overrides are kept and stay flagged; a template's as they stand). */
export async function refreshPrices(ctx: Ctx, input: { versionId: string; lineIds?: string[] }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(
    async (tx) => {
      const v = await draftVersion(tx, input.versionId);
      const { at, refreshed, gone } = await repriceLines(tx, v, input.lineIds ? { id: { in: input.lineIds } } : {});
      // only a full refresh moves the price date (a partial one leaves other lines at their old prices)
      if (!input.lineIds)
        await tx.estimateVersion.update({ where: { id: v.id }, data: { priceListAsOf: asDbDate(at) } });
      await recomputeTotals(tx, v.id);
      await log(tx, ctx, "estimate.prices.refresh", "EstimateVersion", v.id, null, { refreshed, at, gone });
      return { refreshed, newPrices: gone.length };
    },
    { timeout: 30_000 },
  );
}

// ───────────── payment terms ─────────────

export async function setPaymentTerms(
  ctx: Ctx,
  input: { versionId: string; terms: { label: string; percent: string }[] },
) {
  assertCan(ctx, "estimate.edit");
  if (input.terms.length && !percentsSumTo100(input.terms.map((t) => t.percent)))
    throw Validation("مجموع الدفعات لازم يكون 100%", [{ message: "TERMS_NOT_100" }]);
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, input.versionId);
    await tx.estimatePaymentTerm.deleteMany({ where: { versionId: v.id } });
    if (input.terms.length)
      await tx.estimatePaymentTerm.createMany({
        data: input.terms.map((t, i) => ({ versionId: v.id, label: t.label, percent: D(t.percent), sortOrder: i })),
      });
    await recomputeTotals(tx, v.id);
    return { ok: true };
  });
}

// ───────────── lifecycle ─────────────

const fmtSummary = (number: string | null, versionNo: number, title: string) =>
  `مقايسة ${number ?? ""} نسخة ${versionNo} — ${title}`;

export async function submitForReview(ctx: Ctx, versionId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    const v = await draftVersion(tx, versionId);
    const est = await tx.estimate.findUniqueOrThrow({
      where: { id: v.estimateId },
      select: { kind: true, number: true, title: true },
    });
    if (est.kind === "TEMPLATE") throw Validation("القالب مش بيتبعت", [{ message: "TEMPLATE_NOT_SENDABLE" }]);
    const lines = await tx.estimateLine.findMany({
      where: { versionId },
      select: { missingPrice: true, overrideUnitPrice: true, qty: true },
    });
    if (lines.length === 0) throw Validation("المقايسة فاضية", [{ message: "ESTIMATE_EMPTY" }]);
    if (lines.some((l) => l.qty.isZero()))
      throw Validation("في بنود كميتها صفر: اكتب كميتها أو شيلها", [{ message: "ZERO_QUANTITIES" }]);
    if (lines.some((l) => l.missingPrice && l.overrideUnitPrice === null))
      throw Validation("في بنود ناقصها سعر: حط سعر أو كمّل الأسعار في الكتالوج", [{ message: "MISSING_PRICES" }]);
    const terms = await tx.estimatePaymentTerm.findMany({ where: { versionId }, select: { percent: true } });
    if (terms.length && !percentsSumTo100(terms.map((t) => t.percent)))
      throw Validation("مجموع الدفعات لازم يكون 100%", [{ message: "TERMS_NOT_100" }]);
    const head = await tx.estimateVersion.update({
      where: { id: versionId },
      data: { status: "IN_REVIEW", submittedAt: new Date() },
      select: { grandTotal: true },
    });
    await requestApproval(tx, ctx, {
      subjectType: "ESTIMATE_VERSION",
      subjectId: versionId,
      summary: fmtSummary(est.number, v.versionNo, est.title),
      data: { estimateId: v.estimateId, grandTotal: head.grandTotal.toFixed(2), versionNo: v.versionNo },
    });
    await log(tx, ctx, "estimate.submit", "EstimateVersion", versionId, null, { grandTotal: head.grandTotal });
    return { status: "IN_REVIEW" as const };
  });
}

/** The estimate before its version: a paper of the client saved at the same moment waits for us, or we for it. */
export const lockEstimateOf = (tx: Tx, versionId: string) =>
  tx.$queryRaw`SELECT e."id" FROM "Estimate" e
    WHERE e."id" = (SELECT v."estimateId" FROM "EstimateVersion" v WHERE v."id" = ${versionId}) FOR UPDATE`;

/** Back to a draft (both rows locked): it picks up what the client bought while it was frozen for the review. */
export async function reopen(tx: Tx, versionId: string) {
  await tx.estimateVersion.update({ where: { id: versionId }, data: { status: "DRAFT", submittedAt: null } });
  if (await syncClientMaterials(tx, versionId)) await recomputeTotals(tx, versionId);
}

/** Withdraw from review / un-approve: back to DRAFT (the open approval request is cancelled). */
export async function returnToDraft(ctx: Ctx, input: { versionId: string; reason: string }) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(async (tx) => {
    // lock order as in approvals.decide: request first, then the estimate and the version
    await tx.$queryRaw`SELECT "id" FROM "ApprovalRequest"
      WHERE "subjectType" = 'ESTIMATE_VERSION' AND "subjectId" = ${input.versionId} AND "status" = 'PENDING' FOR UPDATE`;
    await lockEstimateOf(tx, input.versionId);
    const v = await lockVersion(tx, input.versionId);
    if (v.status !== "IN_REVIEW" && v.status !== "APPROVED_INTERNAL")
      throw Conflict("NOT_IN_REVIEW", "المقايسة مش في المراجعة");
    await cancelOpen(tx, ctx, "ESTIMATE_VERSION", v.id);
    await reopen(tx, v.id);
    await log(
      tx,
      ctx,
      "estimate.return",
      "EstimateVersion",
      v.id,
      { status: v.status },
      { status: "DRAFT", reason: input.reason },
    );
    return { status: "DRAFT" as const };
  });
}

/** Title, area, region name and bill-to frozen with the sent version (a later edit of the estimate or client never
 * changes a sent PDF). */
async function documentSnapshot(tx: Tx, versionId: string) {
  const v = await tx.estimateVersion.findUniqueOrThrow({
    where: { id: versionId },
    select: {
      region: { select: { nameAr: true } },
      estimate: {
        select: { title: true, areaM2: true, client: { select: { name: true, phone: true, address: true } } },
      },
    },
  });
  return {
    titleSnapshot: v.estimate.title,
    areaM2Snapshot: v.estimate.areaM2,
    regionNameSnapshot: v.region.nameAr,
    billToNameSnapshot: v.estimate.client?.name ?? null,
    billToPhoneSnapshot: v.estimate.client?.phone ?? null,
    billToAddressSnapshot: v.estimate.client?.address ?? null,
  };
}

const docForHash = (d: {
  titleSnapshot: string;
  areaM2Snapshot: { toString(): string } | null;
  regionNameSnapshot: string | null;
  billToNameSnapshot: string | null;
  billToPhoneSnapshot: string | null;
  billToAddressSnapshot: string | null;
}) => ({
  title: d.titleSnapshot,
  areaM2: d.areaM2Snapshot?.toString() ?? null,
  region: d.regionNameSnapshot,
  billToName: d.billToNameSnapshot,
  billToPhone: d.billToPhoneSnapshot,
  billToAddress: d.billToAddressSnapshot,
});

/** Snapshot rows → contentHash (used at send and by the freeze tests). Sent versions include their document snapshot. */
export async function snapshotOf(client: Tx | typeof db, versionId: string): Promise<SnapshotInput> {
  const v = await client.estimateVersion.findUniqueOrThrow({
    where: { id: versionId },
    include: {
      sections: true,
      lines: { include: { components: true } },
      rooms: { include: { openings: true } },
      measureSheets: { include: { rows: true } },
      photos: true,
      paymentTerms: true,
    },
  });
  return {
    header: {
      regionId: v.regionId,
      priceListAsOf: dateOnly(v.priceListAsOf),
      supervisionPct: v.supervisionPct,
      discountAmount: v.discountAmount,
      discountReason: v.discountReason,
      discountReasonOnPdf: v.discountReasonOnPdf,
      taxPct: v.taxPct,
      subtotalMaterials: v.subtotalMaterials,
      subtotalLabor: v.subtotalLabor,
      directCost: v.directCost,
      supervisionAmount: v.supervisionAmount,
      taxAmount: v.taxAmount,
      grandTotal: v.grandTotal,
      notes: v.notes,
      terms: v.terms,
      clientMaterialsTotal: v.clientMaterialsTotal,
      superviseClientMaterials: v.superviseClientMaterials,
      waterproofUpstand: v.waterproofUpstand,
    },
    sections: v.sections,
    lines: v.lines,
    rooms: v.rooms,
    sheets: v.measureSheets,
    photos: v.photos,
    terms: v.paymentTerms,
    ...(v.sentAt
      ? {
          document: docForHash({
            titleSnapshot: v.titleSnapshot ?? "",
            areaM2Snapshot: v.areaM2Snapshot,
            regionNameSnapshot: v.regionNameSnapshot,
            billToNameSnapshot: v.billToNameSnapshot,
            billToPhoneSnapshot: v.billToPhoneSnapshot,
            billToAddressSnapshot: v.billToAddressSnapshot,
          }),
        }
      : {}),
  };
}

/** The layouts a client may be given: rendered at send, so the stored file is what was sent. */
const CLIENT_PDFS = ["client-summary", "client-detailed"] as const;

/** Queues the client PDFs with the download route's singleton key, inside the send transaction. */
async function queueClientPdfs(tx: Tx, ctx: Ctx, versionId: string) {
  // the worker installs the queue's tables; before its first start the download route renders on demand
  const [queue] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT to_regclass('pgboss.job') IS NOT NULL AS "ready"`;
  if (!queue?.ready) return console.warn("[estimate.send] job queue not installed; PDFs render on first download");
  await getBoss();
  for (const variant of CLIENT_PDFS) {
    const key = await estimatePdfKey(tx, versionId, variant);
    await enqueue(
      "pdf.render",
      { kind: "estimate", id: versionId, variant, requestedById: ctx.userId },
      { tx, singletonKey: key! },
    );
  }
}

export async function sendVersion(ctx: Ctx, versionId: string) {
  assertCan(ctx, "estimate.send");
  return db.$transaction(
    async (tx) => {
      const head = await tx.estimateVersion.findUnique({ where: { id: versionId }, select: { estimateId: true } });
      if (!head) throw NotFound("نسخة المقايسة");
      await tx.$queryRaw`SELECT "id" FROM "Estimate" WHERE "id" = ${head.estimateId} FOR UPDATE`;
      const v = await lockVersion(tx, versionId);
      if (v.status !== "APPROVED_INTERNAL")
        throw Conflict("NOT_APPROVED", "المقايسة لازم تتوافق عليها الأول قبل الإرسال");
      const siblings = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT "id", "status"::text AS "status" FROM "EstimateVersion"
      WHERE "estimateId" = ${v.estimateId} AND "id" <> ${v.id} ORDER BY "id" FOR UPDATE`;
      if (siblings.some((s) => s.status === "ACCEPTED"))
        throw Conflict("ESTIMATE_ACCEPTED", "المقايسة دي العميل وافق عليها؛ أي تعديل بيبقى أمر تغيير");
      const owner = await tx.estimate.findUniqueOrThrow({ where: { id: v.estimateId }, select: { clientId: true } });
      if (!owner.clientId) throw Validation("اختار العميل قبل الإرسال", [{ message: "CLIENT_REQUIRED" }]);
      const s = await getSettings(tx, ["estimate.validityDays"]);
      const cur = await tx.estimateVersion.findUniqueOrThrow({ where: { id: v.id }, select: { validUntil: true } });
      const today = todayCairo();
      const validUntil =
        cur.validUntil && dateOnly(cur.validUntil) >= today
          ? cur.validUntil
          : asDbDate(addDays(today, s["estimate.validityDays"]));
      const doc = await documentSnapshot(tx, v.id);
      const contentHash = contentHashOf({ ...(await snapshotOf(tx, v.id)), document: docForHash(doc) });
      const sentAt = new Date();
      // ONE update: status, sentAt, contentHash, validUntil and the document snapshot together (the DB guard requires it)
      await tx.estimateVersion.update({
        where: { id: v.id },
        data: { status: "SENT", sentAt, contentHash, validUntil, ...doc },
      });
      const old = siblings.filter((x) => ["SENT", "REJECTED", "EXPIRED"].includes(x.status)).map((x) => x.id);
      if (old.length)
        await tx.estimateVersion.updateMany({ where: { id: { in: old } }, data: { status: "SUPERSEDED" } });
      const est = await tx.estimate.update({
        where: { id: v.estimateId },
        data: { currentVersionNo: v.versionNo },
        select: { clientId: true, title: true },
      });
      if (est.clientId)
        await clientEvent(tx, {
          clientId: est.clientId,
          type: "estimate_sent",
          body: est.title,
          data: { estimateId: v.estimateId, versionId: v.id },
          actorId: ctx.userId,
        });
      if (est.clientId)
        await advanceStageInTx(tx, {
          clientId: est.clientId,
          to: "ESTIMATE",
          event: "estimate.sent",
          entityType: "EstimateVersion",
          entityId: v.id,
          actorId: ctx.userId,
        });
      await log(tx, ctx, "estimate.send", "EstimateVersion", v.id, null, {
        contentHash,
        validUntil: dateOnly(validUntil),
        superseded: old,
      });
      await queueClientPdfs(tx, ctx, v.id);
      return { status: "SENT" as const, contentHash, sentAt: sentAt.toISOString() };
    },
    { timeout: 30_000 },
  );
}

/** v(N+1) as a DRAFT copy of the latest version (snapshots and overrides kept; the drift banner shows changes). */
export async function createNextVersion(ctx: Ctx, estimateId: string) {
  assertCan(ctx, "estimate.edit");
  return db.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string; kind: string }[]>`
        SELECT "id", "kind"::text AS "kind" FROM "Estimate" WHERE "id" = ${estimateId} FOR UPDATE`;
      if (!locked[0]) throw NotFound("المقايسة");
      if (locked[0].kind === "TEMPLATE")
        throw Validation("القالب له نسخة واحدة", [{ message: "TEMPLATE_NOT_SENDABLE" }]);
      const versions = await tx.estimateVersion.findMany({
        where: { estimateId },
        orderBy: { versionNo: "desc" },
        select: {
          id: true,
          versionNo: true,
          status: true,
          regionId: true,
          priceListAsOf: true,
          supervisionPct: true,
          discountAmount: true,
          discountReason: true,
          discountReasonOnPdf: true,
          taxPct: true,
          notes: true,
          terms: true,
          superviseClientMaterials: true,
          waterproofUpstand: true,
        },
      });
      if (versions.some((x) => x.status === "ACCEPTED"))
        throw Conflict("ESTIMATE_ACCEPTED", "المقايسة دي العميل وافق عليها؛ أي تعديل بيبقى أمر تغيير");
      const open = versions.find((x) => ["DRAFT", "IN_REVIEW", "APPROVED_INTERNAL"].includes(x.status));
      if (open) return { versionId: open.id, versionNo: open.versionNo, created: false };
      const last = versions[0]!;
      const nv = await tx.estimateVersion.create({
        data: {
          estimateId,
          versionNo: last.versionNo + 1,
          regionId: last.regionId,
          priceListAsOf: last.priceListAsOf,
          supervisionPct: last.supervisionPct,
          discountAmount: last.discountAmount,
          discountReason: last.discountReason,
          discountReasonOnPdf: last.discountReasonOnPdf,
          taxPct: last.taxPct,
          notes: last.notes,
          terms: last.terms,
          superviseClientMaterials: last.superviseClientMaterials,
          waterproofUpstand: last.waterproofUpstand,
          createdById: ctx.userId,
        },
      });
      await copyContent(tx, last.id, nv.id, null, { sameEstimate: true, photos: true });
      // what the client bought while the last version was with them
      await syncClientMaterials(tx, nv.id);
      await recomputeTotals(tx, nv.id);
      await log(tx, ctx, "estimate.version.create", "EstimateVersion", nv.id, null, {
        from: last.id,
        versionNo: nv.versionNo,
      });
      return { versionId: nv.id, versionNo: nv.versionNo, created: true };
    },
    { timeout: 30_000 },
  );
}

/** Staff record the client's decision on a SENT version (channel STAFF_RECORDED; portal decisions come in phase 7). */
export async function recordClientDecision(ctx: Ctx, input: DecisionInput) {
  assertCan(ctx, "estimate.recordClientDecision");
  return db.$transaction(async (tx) => {
    const head = await tx.estimateVersion.findUnique({ where: { id: input.versionId }, select: { estimateId: true } });
    if (!head) throw NotFound("نسخة المقايسة");
    await tx.$queryRaw`SELECT "id" FROM "Estimate" WHERE "id" = ${head.estimateId} FOR UPDATE`;
    const v = await lockVersion(tx, input.versionId);
    if (v.status !== "SENT") throw Conflict("NOT_SENT", "القرار بيتسجل على نسخة متبعتة بس");
    if (input.decision === "ACCEPTED") {
      // same rule as a quotation: past its validity date the prices are no longer offered, whether or not the
      // nightly job has marked the version EXPIRED yet
      const valid = await tx.estimateVersion.findUniqueOrThrow({ where: { id: v.id }, select: { validUntil: true } });
      if (valid.validUntil && dateOnly(valid.validUntil) < todayCairo())
        throw Conflict("ESTIMATE_EXPIRED", "صلاحية المقايسة خلصت؛ اعمل نسخة جديدة بأسعار النهارده");
      // a newer open version would be orphaned (it could never be sent): a draft is discarded, one in review blocks
      const open = await tx.estimateVersion.findMany({
        where: {
          estimateId: v.estimateId,
          id: { not: v.id },
          status: { in: ["DRAFT", "IN_REVIEW", "APPROVED_INTERNAL"] },
        },
        select: { id: true, status: true },
      });
      if (open.some((o) => o.status !== "DRAFT"))
        throw Conflict("OPEN_VERSION_IN_REVIEW", "في نسخة أحدث في المراجعة: رجّعها للتعديل الأول");
      if (open.length)
        await tx.estimateVersion.deleteMany({ where: { id: { in: open.map((o) => o.id) }, status: "DRAFT" } });
    }
    if (input.evidenceAssetId) {
      // the signed paper or screenshot was uploaded for this estimate's client
      const a = await tx.mediaAsset.findUnique({ where: { id: input.evidenceAssetId }, select: { clientId: true } });
      const owner = await tx.estimate.findUniqueOrThrow({ where: { id: v.estimateId }, select: { clientId: true } });
      if (!a?.clientId || a.clientId !== owner.clientId)
        throw Validation("المرفق مش صالح", [{ message: "ATTACHMENT_INVALID" }]);
    }
    const now = new Date();
    await tx.estimateVersion.update({
      where: { id: v.id },
      data:
        input.decision === "ACCEPTED"
          ? {
              status: "ACCEPTED",
              acceptedAt: now,
              acceptedById: ctx.userId,
              decisionNote: input.reason ?? null,
              decisionChannel: "STAFF_RECORDED",
              decidedById: ctx.userId,
              decisionEvidenceAssetId: input.evidenceAssetId ?? null,
            }
          : {
              status: "REJECTED",
              rejectedAt: now,
              rejectedReason: input.reason!,
              decisionChannel: "STAFF_RECORDED",
              decidedById: ctx.userId,
              decisionEvidenceAssetId: input.evidenceAssetId ?? null,
            },
    });
    const est = await tx.estimate.findUniqueOrThrow({
      where: { id: v.estimateId },
      select: { clientId: true, title: true },
    });
    if (est.clientId && input.decision === "ACCEPTED")
      await clientEvent(tx, {
        clientId: est.clientId,
        type: "estimate_accepted",
        body: est.title,
        data: { estimateId: head.estimateId, versionId: v.id },
        actorId: ctx.userId,
      });
    if (est.clientId) {
      if (input.decision === "ACCEPTED")
        await advanceStageInTx(tx, {
          clientId: est.clientId,
          to: "CONTRACT",
          event: "estimate.accepted",
          entityType: "EstimateVersion",
          entityId: v.id,
          actorId: ctx.userId,
        });
      else
        await clientEvent(tx, {
          clientId: est.clientId,
          type: "estimate_rejected",
          body: input.reason ?? null,
          data: { estimateId: head.estimateId, versionId: v.id },
          actorId: ctx.userId,
        });
    }
    await log(
      tx,
      ctx,
      "estimate.decision",
      "EstimateVersion",
      v.id,
      { status: "SENT" },
      {
        decision: input.decision,
        reason: input.reason ?? null,
        channel: "STAFF_RECORDED",
      },
    );
    return { status: input.decision };
  });
}

/** Nightly: SENT versions past validUntil → EXPIRED. */
export async function expireSentVersions(today = todayCairo()) {
  return db.$transaction(async (tx) => {
    const due = await tx.estimateVersion.findMany({
      where: { status: "SENT", validUntil: { lt: asDbDate(today) } },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    if (due.length === 0) return { expired: 0 };
    const changed = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "EstimateVersion" SET "status" = 'EXPIRED'
      WHERE "id" = ANY(${due.map((d) => d.id)}::text[]) AND "status" = 'SENT' RETURNING "id"`;
    if (changed.length)
      await audit(tx, {
        actorId: null,
        action: "estimate.expire",
        entityType: "EstimateVersion",
        entityId: today,
        after: { ids: changed.map((d) => d.id) },
      });
    return { expired: changed.length };
  });
}
