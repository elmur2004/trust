import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { bomRollup, D } from "@/lib/money";
import { todayCairo } from "@/lib/time";
import { decide } from "@/modules/approvals/service";
import * as catalog from "@/modules/catalog/service";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { contentHashOf } from "../hash";
import { buildEstimatePdfData } from "../pdf-data";
import { getEditor } from "../repo";
import * as svc from "../service";

const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return toProblem(e).status;
  }
};

describe("estimates lifecycle (real Postgres)", () => {
  let manager: Ctx;
  let owner: Ctx;
  let accountant: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;

  let clientNo = 0;
  async function draftWithLine(qty = "120") {
    // sending needs a client
    const client = await db.client.create({
      data: { code: `CL-E-${++clientNo}`, name: "عميل المقايسة", phone: "01000000009" },
    });
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "شقة اختبار",
      regionId: cat.region.id,
      clientId: client.id,
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    const { lineId } = await svc.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: cat.item.id,
      qty,
      clientSuppliedMaterials: false,
    });
    return { ...e, sectionId, lineId };
  }

  async function approveAndSend(versionId: string) {
    await svc.submitForReview(manager, versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    return svc.sendVersion(manager, versionId);
  }

  beforeAll(async () => {
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    accountant = { userId: (await buildUser(db, { role: "ACCOUNTANT" })).id, role: "ACCOUNTANT" };
    cat = await buildBrickCatalog(db);
  });

  it("creates a numbered draft and prices a line from the catalog with a BOM snapshot", async () => {
    const d = await draftWithLine();
    expect(d.number).toMatch(/^EST-\d{4}-\d{4}$/);
    const line = await db.estimateLine.findUniqueOrThrow({ where: { id: d.lineId }, include: { components: true } });
    expect(line.computedUnitPrice.toFixed(4)).toBe("372.8750");
    expect(line.lineTotal.toFixed(2)).toBe("44745.00");
    expect(line.components).toHaveLength(4);
    expect(line.components.every((c) => c.materialPriceId)).toBe(true);
    expect(line.laborRateId).toBeTruthy();
    const v = await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } });
    expect(v.directCost.toFixed(2)).toBe("44745.00");
    expect(v.supervisionAmount.toFixed(2)).toBe("6711.75"); // 15 % default
    expect(v.grandTotal.toFixed(2)).toBe("51456.75");
  });

  it("persisted totals always equal the calculator after random edits", async () => {
    const d = await draftWithLine("10");
    await svc.setQuantities(manager, { versionId: d.versionId, rows: [{ lineId: d.lineId, qty: "33.333" }] });
    const { lineId: l2 } = await svc.addLine(manager, {
      versionId: d.versionId,
      sectionId: d.sectionId,
      catalogItemId: cat.item.id,
      qty: "7.5",
      clientSuppliedMaterials: true,
    });
    await svc.overrideLinePrice(manager, { lineId: l2, unitPrice: "99.9999", reason: "سعر متفق عليه" });
    const rev = (await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } })).editRevision;
    await svc.updateHeader(manager, {
      versionId: d.versionId,
      expectedRevision: rev,
      supervisionPct: "12.5",
      discountAmount: "150",
      discountReason: "عميل قديم",
    });
    const ed = await getEditor(owner, d.versionId);
    const lines = ed!.sections.flatMap((s) => s.lines);
    const sumLines = lines.reduce((a, l) => a.plus(D(l.lineTotal)), D("0"));
    expect(D(ed!.version.directCost).eq(sumLines)).toBe(true);
    const sup = D(ed!.version.directCost).times("12.5").div(100).toDecimalPlaces(2);
    expect(D(ed!.version.grandTotal).eq(D(ed!.version.directCost).plus(sup).minus("150"))).toBe(true);
  });

  it("a stale editor revision is a 409; a discount needs a reason (422)", async () => {
    const d = await draftWithLine();
    expect(
      await status(svc.updateHeader(manager, { versionId: d.versionId, expectedRevision: 0, supervisionPct: "10" })),
    ).toBe(409);
    const rev = (await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } })).editRevision;
    expect(
      await status(svc.updateHeader(manager, { versionId: d.versionId, expectedRevision: rev, discountAmount: "100" })),
    ).toBe(422);
  });

  it("review → approve → send freezes the version; a later price change never changes v1", async () => {
    const d = await draftWithLine();
    // cannot send before approval
    expect(await status(svc.sendVersion(manager, d.versionId))).toBe(409);
    await svc.submitForReview(manager, d.versionId);
    // in review: no edits (service 423 and DB trigger)
    expect(
      await status(svc.setQuantities(manager, { versionId: d.versionId, rows: [{ lineId: d.lineId, qty: "1" }] })),
    ).toBe(423);
    expect(await status(db.estimateLine.update({ where: { id: d.lineId }, data: { qty: "1" } }))).toBe(423);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: d.versionId, status: "PENDING" } });
    // return for changes needs a comment
    expect(await status(decide(manager, { requestId: req.id, decision: "RETURNED" }))).toBe(422);
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
    const sent = await svc.sendVersion(manager, d.versionId);
    expect(sent.status).toBe("SENT");

    const before = await svc.snapshotOf(db, d.versionId);
    expect(contentHashOf(before)).toBe(sent.contentHash);
    const v1 = await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } });
    expect(v1.validUntil).not.toBeNull();

    // raise cement and labour in the catalog
    await catalog.addMaterialPrice(manager, {
      materialId: cat.materials.cement.id,
      unitPrice: "9999",
      effectiveFrom: todayCairo(),
    });
    await catalog.addLaborRate(manager, { itemId: cat.item.id, unitRate: "500", effectiveFrom: todayCairo() });
    const after = await svc.snapshotOf(db, d.versionId);
    expect(after).toEqual(before);
    expect(contentHashOf(after)).toBe(sent.contentHash);

    // raw SQL attacks on the frozen version → immutable (423)
    expect(await status(db.estimateVersion.update({ where: { id: d.versionId }, data: { grandTotal: "1" } }))).toBe(
      423,
    );
    expect(
      await status(
        db.estimateLineComponent.updateMany({
          where: { line: { versionId: d.versionId } },
          data: { unitPriceSnapshot: "1" },
        }),
      ),
    ).toBe(423);
    expect(await status(db.estimateLine.deleteMany({ where: { versionId: d.versionId } }))).toBe(423);

    // v2 copies v1 and shows the drift
    const v2 = await svc.createNextVersion(manager, d.estimateId);
    expect(v2.versionNo).toBe(2);
    const drift = await svc.getDrift(manager, v2.versionId);
    expect(drift).toHaveLength(1);
    await svc.refreshPrices(manager, { versionId: v2.versionId });
    expect(await svc.getDrift(manager, v2.versionId)).toEqual([]);
    const v2row = await db.estimateVersion.findUniqueOrThrow({ where: { id: v2.versionId } });
    expect(v2row.grandTotal.gt(v1.grandTotal)).toBe(true);

    // the sent v1 PDF never follows later edits of the estimate or the client
    const pdfBefore = await buildEstimatePdfData(db, d.versionId, "client-detailed");
    // (the estimate's client can no longer be swapped once sent: the client record itself is edited instead)
    const { clientId } = await db.estimate.findUniqueOrThrow({ where: { id: d.estimateId } });
    await db.client.update({ where: { id: clientId! }, data: { name: "اسم متعدّل", address: "عنوان تاني" } });
    const rev2 = (await db.estimateVersion.findUniqueOrThrow({ where: { id: v2.versionId } })).editRevision;
    await svc.updateHeader(manager, {
      versionId: v2.versionId,
      expectedRevision: rev2,
      title: "عنوان جديد",
    });
    expect(await buildEstimatePdfData(db, d.versionId, "client-detailed")).toEqual(pdfBefore);
    expect(contentHashOf(await svc.snapshotOf(db, d.versionId))).toBe(sent.contentHash);

    // sending v2 supersedes v1
    await approveAndSend(v2.versionId);
    expect((await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } })).status).toBe("SUPERSEDED");
  });

  it("client decision: accepted is final; BOM roll-up of the accepted version", async () => {
    const d = await draftWithLine("120");
    await approveAndSend(d.versionId);
    // accountant cannot record decisions
    expect(await status(svc.recordClientDecision(accountant, { versionId: d.versionId, decision: "ACCEPTED" }))).toBe(
      403,
    );
    await svc.recordClientDecision(manager, { versionId: d.versionId, decision: "ACCEPTED" });
    const v = await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } });
    expect(v.status).toBe("ACCEPTED");
    expect(v.decisionChannel).toBe("STAFF_RECORDED");
    expect(await status(svc.createNextVersion(manager, d.estimateId))).toBe(409);
    expect(
      await status(db.estimateVersion.update({ where: { id: d.versionId }, data: { status: "SUPERSEDED" } })),
    ).toBe(423);

    const lines = await db.estimateLine.findMany({ where: { versionId: d.versionId }, include: { components: true } });
    const rollup = bomRollup(
      lines.map((l) => ({
        qty: l.qty,
        components: l.components.map((c) => ({
          materialId: c.materialId,
          qtyPerUnit: c.qtyPerUnit,
          wastePct: c.wastePct,
        })),
      })),
    );
    expect(rollup.get(cat.materials.brick.id)!.toFixed(3)).toBe("6930.000"); // 120 × 55 × 1.05
    expect(rollup.get(cat.materials.cement.id)!.toFixed(3)).toBe("3.600");
  });

  it("missing prices block review unless overridden; terms must total 100", async () => {
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: "ناقص سعر",
      regionId: cat.region.id,
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "قسم" });
    const bare = await catalog.saveItem(manager, {
      nameAr: `بند بلا مصنعية ${cat.tag}`,
      categoryId: cat.category.id,
      unitId: cat.units.m2!,
      pricingMode: "BOM_PLUS_LABOR",
    });
    const { lineId } = await svc.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: bare.id,
      qty: "5",
      clientSuppliedMaterials: false,
    });
    expect(await status(svc.submitForReview(manager, e.versionId))).toBe(422);
    await svc.overrideLinePrice(manager, { lineId, unitPrice: "100", reason: "سعر تقديري" });
    expect(
      await status(svc.setPaymentTerms(manager, { versionId: e.versionId, terms: [{ label: "مقدم", percent: "50" }] })),
    ).toBe(422);
    await svc.setPaymentTerms(manager, {
      versionId: e.versionId,
      terms: [
        { label: "مقدم", percent: "50" },
        { label: "تسليم", percent: "50" },
      ],
    });
    expect(await status(svc.submitForReview(manager, e.versionId))).toBe(200);
  });

  it("templates re-price at the new region and date; a copy drops overrides", async () => {
    const d = await draftWithLine("10");
    await svc.overrideLinePrice(manager, { lineId: d.lineId, unitPrice: "1", reason: "تجربة" });
    const t = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب اختبار" });
    const fromTemplate = await svc.createEstimate(manager, {
      from: { kind: "template", templateId: t.templateId },
      title: "من القالب",
      regionId: cat.region.id,
    });
    const lines = await db.estimateLine.findMany({ where: { versionId: fromTemplate.versionId } });
    expect(lines).toHaveLength(1);
    expect(lines[0]!.overrideUnitPrice).toBeNull();
    expect(lines[0]!.computedUnitPrice.gt(1)).toBe(true);
    await svc.deleteTemplate(manager, t.templateId);
  });

  it("two concurrent sends: exactly one succeeds", async () => {
    const d = await draftWithLine();
    await svc.submitForReview(manager, d.versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: d.versionId, status: "PENDING" } });
    await decide(owner, { requestId: req.id, decision: "APPROVED" });
    const r = await Promise.allSettled([svc.sendVersion(manager, d.versionId), svc.sendVersion(owner, d.versionId)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("expiry job moves SENT versions past validUntil to EXPIRED", async () => {
    const d = await draftWithLine();
    await approveAndSend(d.versionId);
    const res = await svc.expireSentVersions("2999-01-01");
    expect(res.expired).toBeGreaterThan(0);
    expect((await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } })).status).toBe("EXPIRED");
  });

  it("accountant sees the estimate without internal costs", async () => {
    const d = await draftWithLine();
    const ed = await getEditor(accountant, d.versionId);
    expect(ed!.internal).toBe(false);
    expect(ed!.margin).toBeNull();
    await svc.overrideLinePrice(manager, { lineId: d.lineId, unitPrice: "500", reason: "سعر خاص" });
    const ed2 = await getEditor(accountant, d.versionId);
    const line = ed2!.sections[0]!.lines[0]!;
    expect(line.materialUnitCost).toBeNull();
    expect(line.contractorName).toBeNull();
    expect(line.computedUnitPrice).toBeNull();
    expect(line.overrideReason).toBeNull();
    expect(line.overridden).toBe(true);
    expect(JSON.stringify(ed2)).not.toContain("372.875");
    expect(await status(svc.getDrift(accountant, d.versionId))).toBe(403);
    expect(await status(svc.addSection(accountant, { versionId: d.versionId, titleAr: "x" }))).toBe(403);
  });
});
