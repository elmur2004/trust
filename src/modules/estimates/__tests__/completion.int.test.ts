import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toProblem } from "@/lib/http/problem";
import { addDays, asDbDate, todayCairo } from "@/lib/time";
import { decide } from "@/modules/approvals/service";
import { searchItems } from "@/modules/catalog/repo";
import { estimatePdfKey } from "@/pdf/keys";
import { buildBrickCatalog } from "@/test/fixtures/catalog";
import { buildUser } from "@/test/fixtures/users";
import { buildEstimatePdfData } from "../pdf-data";
import { estimatePrepStatus } from "../prep";
import { clientOptions, estimateOptions, getEditor, listEstimates } from "../repo";
import * as svc from "../service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    const { body } = toProblem(e);
    return (body.details as { message: string }[] | undefined)?.[0]?.message ?? body.code;
  }
};

describe("estimates: completion batch (real Postgres)", () => {
  let manager: Ctx;
  let owner: Ctx;
  let cat: Awaited<ReturnType<typeof buildBrickCatalog>>;
  let boss: PgBoss;
  let n = 0;

  const newClient = (name: string) =>
    db.client.create({
      data: { code: `CL-T-${++n}-${Date.now()}`, name, phone: `0101000${String(1000 + n)}`, address: "العبور" },
    });

  async function draft(opts: { clientId?: string | null; title?: string } = {}) {
    const clientId = opts.clientId === undefined ? (await newClient("عميل")).id : opts.clientId;
    const e = await svc.createEstimate(manager, {
      from: { kind: "blank" },
      title: opts.title ?? "شقة اختبار",
      regionId: cat.region.id,
      clientId,
    });
    const { sectionId } = await svc.addSection(manager, { versionId: e.versionId, titleAr: "مباني" });
    const { lineId } = await svc.addLine(manager, {
      versionId: e.versionId,
      sectionId,
      catalogItemId: cat.item.id,
      qty: "10",
      clientSuppliedMaterials: false,
    });
    return { ...e, sectionId, lineId, clientId };
  }
  const revision = async (id: string) => (await db.estimateVersion.findUniqueOrThrow({ where: { id } })).editRevision;
  async function approve(versionId: string) {
    await svc.submitForReview(manager, versionId);
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: versionId, status: "PENDING" } });
    await decide(manager, { requestId: req.id, decision: "APPROVED" });
  }
  async function send(versionId: string) {
    await approve(versionId);
    return svc.sendVersion(manager, versionId);
  }
  const header = async (
    versionId: string,
    rest: Omit<Parameters<typeof svc.updateHeader>[1], "versionId" | "expectedRevision">,
  ) => svc.updateHeader(manager, { versionId, expectedRevision: await revision(versionId), ...rest });

  beforeAll(async () => {
    boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: "pgboss", schedule: false });
    boss.on("error", () => undefined);
    await boss.start();
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    cat = await buildBrickCatalog(db);
  });
  afterAll(async () => {
    const g = globalThis as unknown as { trustBoss?: Promise<PgBoss> };
    await (await g.trustBoss)?.stop({ graceful: false });
    await boss.stop({ graceful: false });
  });

  it("edits the details of a draft and of a template; a past validity date is refused", async () => {
    const d = await draft({ clientId: null });
    const client = await newClient("منى");
    await header(d.versionId, {
      title: "عنوان جديد",
      clientId: client.id,
      areaM2: "150",
      validUntil: addDays(todayCairo(), 30),
      terms: "شرط أول",
      notes: "ملاحظة",
    });
    const ed = (await getEditor(manager, d.versionId))!;
    expect(ed.estimate.title).toBe("عنوان جديد");
    expect(ed.estimate.client?.id).toBe(client.id);
    expect(ed.estimate.areaM2).toBe("150");
    expect(ed.version.validUntil).toBe(addDays(todayCairo(), 30));
    expect(ed.version.terms).toBe("شرط أول");
    expect(await code(header(d.versionId, { validUntil: addDays(todayCairo(), -1) }))).toBe("VALID_UNTIL_PAST");
    expect(await code(svc.updateHeader(manager, { versionId: d.versionId, expectedRevision: 0, title: "قديم" }))).toBe(
      "STALE",
    );

    const t = await svc.saveAsTemplate(manager, { versionId: d.versionId, title: "قالب" });
    await header(t.versionId, { title: "قالب معدّل" });
    expect((await db.estimate.findUniqueOrThrow({ where: { id: t.templateId } })).title).toBe("قالب معدّل");
    expect(await code(header(t.versionId, { clientId: client.id }))).toBe("TEMPLATE_NO_CLIENT");
  });

  it("copies an estimate: re-priced, custom lines kept, overrides of catalog lines dropped", async () => {
    const d = await draft({ title: "شقة أحمد ١٥٠" });
    await svc.overrideLinePrice(manager, { lineId: d.lineId, unitPrice: "1", reason: "تجربة" });
    const options = await estimateOptions(manager, "احمد 150");
    expect(options.map((o) => o.id)).toContain(d.versionId);
    const copy = await svc.createEstimate(manager, {
      from: { kind: "copy", versionId: d.versionId },
      title: "نسخة",
      regionId: cat.region.id,
    });
    expect(copy.number).not.toBe(d.number);
    const lines = await db.estimateLine.findMany({ where: { versionId: copy.versionId } });
    expect(lines).toHaveLength(1);
    expect(lines[0]!.overrideUnitPrice).toBeNull();
  });

  it("orders sections for the PDF and moves a line to the end of another section", async () => {
    const d = await draft();
    const b = await svc.addSection(manager, { versionId: d.versionId, titleAr: "دهانات" });
    const { lineId: first } = await svc.addLine(manager, {
      versionId: d.versionId,
      sectionId: b.sectionId,
      catalogItemId: cat.item.id,
      qty: "1",
      clientSuppliedMaterials: false,
    });
    await svc.reorderSections(manager, { versionId: d.versionId, sectionIds: [b.sectionId, d.sectionId] });
    let pdf = await buildEstimatePdfData(db, d.versionId, "client-detailed");
    expect(pdf.sections.map((s) => s.titleAr)).toEqual(["دهانات", "مباني"]);
    await svc.updateLine(manager, { lineId: d.lineId, sectionId: b.sectionId });
    const ed = (await getEditor(manager, d.versionId))!;
    expect(ed.sections[0]!.lines.map((l) => l.id)).toEqual([first, d.lineId]);
    expect(ed.sections[1]!.lines).toEqual([]);
    pdf = await buildEstimatePdfData(db, d.versionId, "client-detailed");
    expect(pdf.sections[0]!.lines).toHaveLength(2);
  });

  it("filters the item search by supplier", async () => {
    const supplier = await db.supplier.create({ data: { name: "مورد الفلتر" } });
    await db.catalogItem.update({ where: { id: cat.item.id }, data: { supplierId: supplier.id } });
    expect((await searchItems(manager, { q: "", supplierId: supplier.id })).map((i) => i.id)).toEqual([cat.item.id]);
    const other = await db.supplier.create({ data: { name: "مورد تاني" } });
    expect(await searchItems(manager, { q: "", supplierId: other.id })).toEqual([]);
    await db.catalogItem.update({ where: { id: cat.item.id }, data: { supplierId: null } });
  });

  it("finds estimates and clients whatever the Arabic spelling", async () => {
    const client = await newClient("أسامة الشرقاوي");
    const d = await draft({ clientId: client.id, title: "شقة المعادي ١٨٠" });
    for (const q of ["شقة المعادي", "شقه المعادى", "180", "١٨٠", "اسامه"]) {
      const r = await listEstimates(manager, { q, page: 1 });
      expect(
        r.rows.map((x) => x.id),
        q,
      ).toContain(d.estimateId);
    }
    for (const q of ["اسامة", "أسامه الشرقاوى", client.phone]) {
      expect(
        (await clientOptions(manager, q)).map((c) => c.id),
        q,
      ).toContain(client.id);
    }
  });

  it("sending needs a client; the client can be added once to a version already past draft", async () => {
    const d = await draft({ clientId: null });
    await approve(d.versionId);
    expect(await code(svc.sendVersion(manager, d.versionId))).toBe("CLIENT_REQUIRED");
    const client = await newClient("كريم");
    await svc.setEstimateClient(manager, { estimateId: d.estimateId, clientId: client.id });
    await svc.sendVersion(manager, d.versionId);
    await svc.recordClientDecision(manager, { versionId: d.versionId, decision: "ACCEPTED" });
    expect(
      await code(svc.setEstimateClient(manager, { estimateId: d.estimateId, clientId: (await newClient("تاني")).id })),
    ).toBe("CLIENT_ALREADY_SET");
    // an old accepted estimate with no client can still get one
    await db.estimate.update({ where: { id: d.estimateId }, data: { clientId: null } });
    await svc.setEstimateClient(manager, { estimateId: d.estimateId, clientId: client.id });
    expect((await db.estimate.findUniqueOrThrow({ where: { id: d.estimateId } })).clientId).toBe(client.id);
    expect((await db.client.findUniqueOrThrow({ where: { id: client.id } })).stage).toBe("CONTRACT");
  });

  it("sending queues both client PDFs with the download route's singleton key", async () => {
    const d = await draft();
    await send(d.versionId);
    const jobs = await db.$queryRaw<{ key: string; variant: string; by: string }[]>`
      SELECT "singleton_key" AS "key", "data"->>'variant' AS "variant", "data"->>'requestedById' AS "by"
      FROM pgboss.job WHERE "name" = 'pdf.render' AND "data"->>'id' = ${d.versionId}`;
    expect(jobs.map((j) => j.variant).sort()).toEqual(["client-detailed", "client-summary"]);
    for (const j of jobs) {
      expect(j.by).toBe(manager.userId);
      expect(j.key).toBe(await estimatePdfKey(db, d.versionId, j.variant as "client-summary"));
    }
  });

  it("keeps the acceptance note and the signed paper, and refuses another client's file", async () => {
    const d = await draft();
    await send(d.versionId);
    const asset = (clientId: string, key: string) =>
      db.mediaAsset.create({
        data: {
          kind: "DOCUMENT",
          storageKey: key,
          fileName: "موقّعة.pdf",
          mime: "application/pdf",
          sizeBytes: 10,
          uploadedById: manager.userId,
          clientId,
        },
      });
    const foreign = await asset((await newClient("غريب")).id, "media/t/foreign.pdf");
    const decide_ = (evidenceAssetId: string) =>
      svc.recordClientDecision(manager, {
        versionId: d.versionId,
        decision: "ACCEPTED",
        reason: "وافق في المكتب",
        evidenceAssetId,
      });
    expect(await code(decide_(foreign.id))).toBe("ATTACHMENT_INVALID");
    const mine = await asset(d.clientId!, "media/t/signed.pdf");
    await decide_(mine.id);
    await expect(
      db.estimateVersion.update({ where: { id: d.versionId }, data: { decisionNote: "كلام تاني" } }),
    ).rejects.toThrow(/immutable/);
    const ed = (await getEditor(manager, d.versionId))!;
    expect(ed.decision).toMatchObject({
      note: "وافق في المكتب",
      channel: "STAFF_RECORDED",
      evidence: { id: mine.id, name: "موقّعة.pdf", image: false },
    });
    expect(ed.decision!.by).toBeTruthy();
  });

  it("an expired version says so, and a new version is the way out", async () => {
    const d = await draft();
    await send(d.versionId);
    await db.$executeRaw`ALTER TABLE "EstimateVersion" DISABLE TRIGGER USER`;
    await db.estimateVersion.update({ where: { id: d.versionId }, data: { validUntil: asDbDate("2020-01-01") } });
    await db.$executeRaw`ALTER TABLE "EstimateVersion" ENABLE TRIGGER USER`;
    expect((await getEditor(manager, d.versionId))!.version.expired).toBe(true);
    expect(await code(svc.recordClientDecision(manager, { versionId: d.versionId, decision: "ACCEPTED" }))).toBe(
      "ESTIMATE_EXPIRED",
    );
    expect((await svc.createNextVersion(manager, d.estimateId)).versionNo).toBe(2);
  });

  it("warns about unpaid estimate preparation, and the setting makes it a gate only the owner passes", async () => {
    const client = await newClient("سارة");
    expect(await estimatePrepStatus(manager, client.id)).toEqual({ state: "NONE", warn: false, blocked: false });
    const service = await db.service.upsert({
      where: { code: "ESTIMATE_PREP" },
      update: {},
      create: { code: "ESTIMATE_PREP", nameAr: "تجهيز مقايسة", basis: "FIXED", defaultPrice: "1500" },
    });
    const q = await db.quotation.create({
      data: {
        number: `QUO-T-${Date.now()}`,
        clientId: client.id,
        subtotal: "1500",
        total: "1500",
        lines: {
          create: { serviceId: service.id, description: "تجهيز", qty: "1", unitPrice: "1500", lineTotal: "1500" },
        },
      },
    });
    await db.$executeRaw`ALTER TABLE "Quotation" DISABLE TRIGGER USER`;
    await db.quotation.update({
      where: { id: q.id },
      data: {
        status: "SENT",
        sentAt: new Date(),
        sentById: manager.userId,
        contentHash: "x",
        billToNameSnapshot: "سارة",
      },
    });
    await db.$executeRaw`ALTER TABLE "Quotation" ENABLE TRIGGER USER`;
    expect(await estimatePrepStatus(manager, client.id)).toEqual({ state: "UNPAID", warn: true, blocked: false });
    const start = (ctx: Ctx, clientId: string | null) =>
      svc.createEstimate(ctx, { from: { kind: "blank" }, title: "تجهيز", regionId: cat.region.id, clientId });
    await start(manager, client.id); // warning only while the setting is off

    await db.setting.upsert({
      where: { key: "crm.requirePaidEstimateQuotation" },
      update: { value: true },
      create: { key: "crm.requirePaidEstimateQuotation", value: true },
    });
    expect(await estimatePrepStatus(manager, client.id)).toMatchObject({ blocked: true });
    expect(await estimatePrepStatus(owner, client.id)).toEqual({ state: "UNPAID", warn: true, blocked: false });
    expect(await code(start(manager, client.id))).toBe("ESTIMATE_PREP_UNPAID");
    await start(owner, client.id);
    // the same gate when the client is added later
    const e = await start(manager, null);
    expect(await code(header(e.versionId, { clientId: client.id }))).toBe("ESTIMATE_PREP_UNPAID");
    expect(await code(svc.setEstimateClient(manager, { estimateId: e.estimateId, clientId: client.id }))).toBe(
      "ESTIMATE_PREP_UNPAID",
    );

    await db.$executeRaw`ALTER TABLE "Invoice" DISABLE TRIGGER USER`;
    await db.invoice.create({
      data: {
        number: `INV-T-${Date.now()}`,
        clientId: client.id,
        quotationId: q.id,
        status: "PAID",
        issueDate: asDbDate(todayCairo()),
        dueDate: asDbDate(todayCairo()),
        billToNameSnapshot: "سارة",
        subtotal: "1500",
        total: "1500",
        paidAmount: "1500",
        createdById: manager.userId,
      },
    });
    await db.$executeRaw`ALTER TABLE "Invoice" ENABLE TRIGGER USER`;
    expect(await estimatePrepStatus(manager, client.id)).toEqual({ state: "PAID", warn: false, blocked: false });
    await start(manager, client.id);
    await db.setting.delete({ where: { key: "crm.requirePaidEstimateQuotation" } });
    // the hand-made paid invoice has no payment rows behind it: the ledger check would flag it
    await db.$executeRaw`ALTER TABLE "Invoice" DISABLE TRIGGER USER`;
    await db.invoice.deleteMany({ where: { quotationId: q.id } });
    await db.$executeRaw`ALTER TABLE "Invoice" ENABLE TRIGGER USER`;
  });

  it("prints the discount reason for the client only when ticked", async () => {
    const d = await draft();
    await header(d.versionId, { discountAmount: "100", discountReason: "خصم لعميل صعب" });
    const reason = async (v: "client-summary" | "internal-costing") =>
      (await buildEstimatePdfData(db, d.versionId, v)).totals.discountReason;
    expect(await reason("client-summary")).toBeNull();
    expect(await reason("internal-costing")).toBe("خصم لعميل صعب");
    await header(d.versionId, { discountReasonOnPdf: true });
    expect(await reason("client-summary")).toBe("خصم لعميل صعب");
    expect((await getEditor(manager, d.versionId))!.version).toMatchObject({
      discountReason: "خصم لعميل صعب",
      discountReasonOnPdf: true,
    });
    // no discount: nothing to print, and the tick goes with it
    await header(d.versionId, { discountAmount: "0" });
    expect(await db.estimateVersion.findUniqueOrThrow({ where: { id: d.versionId } })).toMatchObject({
      discountReason: null,
      discountReasonOnPdf: false,
    });
  });

  it("shows an archived contractor on its line", async () => {
    const d = await draft();
    const c = await db.contractor.create({ data: { name: "مقاول قديم" } });
    await svc.updateLine(manager, { lineId: d.lineId, contractorId: c.id });
    await db.contractor.update({ where: { id: c.id }, data: { isActive: false } });
    expect((await getEditor(manager, d.versionId))!.sections[0]!.lines[0]).toMatchObject({
      contractorId: c.id,
      contractorName: "مقاول قديم",
      contractorArchived: true,
    });
  });

  it("changes a draft's PDF cache key when the client or company details change", async () => {
    const d = await draft();
    const key = () => estimatePdfKey(db, d.versionId, "client-summary");
    const first = await key();
    expect(await key()).toBe(first);
    await db.client.update({ where: { id: d.clientId! }, data: { address: "الشيخ زايد" } });
    const second = await key();
    expect(second).not.toBe(first);
    await db.setting.upsert({
      where: { key: "company.phone" },
      update: { value: "01099999999" },
      create: { key: "company.phone", value: "01099999999" },
    });
    expect(await key()).not.toBe(second);
  });
});
