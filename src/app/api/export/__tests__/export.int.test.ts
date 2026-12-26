/** Excel exports: real numbers and dates, Arabic headers, text kept as text, the page's permission and filters. */
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx, Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { toXlsx } from "@/lib/xlsx";
import { decide } from "@/modules/approvals/service";
import * as stock from "@/modules/inventory/service";
import { buildUser } from "@/test/fixtures/users";
import { buildExport, EXPORT_KINDS } from "../[kind]/build";

const ctxFor = async (role: Role): Promise<Ctx> => ({
  userId: (await buildUser(db, { role })).id,
  role,
  ...(role === "SITE_ENGINEER" || role === "CLIENT" ? { projectIds: [] } : {}),
});

async function open(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb.worksheets[0]!;
}

describe("toXlsx", () => {
  it("writes numbers, Cairo times and totals, and keeps formulas as text", async () => {
    const ws = await open(
      await toXlsx({
        name: "تجربة",
        columns: [
          { header: "الاسم" },
          { header: "المبلغ", type: "money", total: true },
          { header: "وقت", type: "datetime" },
        ],
        rows: [
          ['=HYPERLINK("x")', "1250.50", "2026-12-23T08:00:00.000Z"],
          ["+201000", "0.10", null],
        ],
        totalLabel: "الإجمالي",
        notes: ["ملاحظة"],
      }),
    );
    expect(ws.views[0]).toMatchObject({ rightToLeft: true });
    expect(ws.getCell("A2").type).toBe(ExcelJS.ValueType.String);
    expect(ws.getCell("A2").value).toBe('=HYPERLINK("x")');
    expect(ws.getCell("A3").value).toBe("+201000");
    expect(ws.getCell("B2").value).toBe(1250.5);
    expect((ws.getCell("C2").value as Date).toISOString()).toBe("2026-12-23T10:00:00.000Z");
    expect(ws.getCell("A4").value).toBe("الإجمالي");
    expect(ws.getCell("B4").value).toBe(1250.6);
    expect(ws.getCell("A6").value).toBe("ملاحظة");
  });
});

describe("export of the office lists", () => {
  let owner: Ctx;
  let projectId: string;
  let employeeId: string;
  beforeAll(async () => {
    owner = await ctxFor("OWNER");
    const region = await db.region.create({ data: { nameAr: "منطقة التصدير" } });
    const client = await db.client.create({
      data: { code: "CL-X-1", name: "=خطر", phone: "01000000077", stage: "LEAD" },
    });
    await db.client.create({ data: { code: "CL-X-2", name: "تاني", phone: "01000000078", stage: "VISIT" } });
    const project = await db.project.create({
      data: { code: "PRJ-X-1", name: "مشروع التصدير", clientId: client.id, regionId: region.id },
    });
    projectId = project.id;
    await db.store.create({ data: { name: "مخزن التصدير", kind: "SITE", projectId } });
    employeeId = (await db.employee.create({ data: { code: "E-X-1", fullName: "موظف", hireDate: new Date() } })).id;
  });

  it("every kind builds for the owner", async () => {
    for (const kind of EXPORT_KINDS) {
      const file = await buildExport(owner, kind, { projectId, employeeId });
      expect((await open(file.buf)).getRow(1).cellCount, kind).toBeGreaterThan(3);
      expect(file.filename).toMatch(new RegExp(`^${kind}-\\d{4}-\\d{2}-\\d{2}\\.xlsx$`));
    }
  });

  it("applies the page's filters and keeps the name as text", async () => {
    const ws = await open((await buildExport(owner, "clients", { stage: "LEAD" })).buf);
    expect(ws.actualRowCount).toBe(2);
    expect(ws.getCell("B2").value).toBe("=خطر");
    expect(ws.getCell("D2").value).toBe("عميل محتمل");
  });

  it("refuses who may not open the page", async () => {
    const eng = await ctxFor("SITE_ENGINEER");
    const client = await ctxFor("CLIENT");
    const keeper = await ctxFor("STOREKEEPER");
    for (const kind of ["invoices", "payments", "positions", "custody", "clients", "audit", "quotations"] as const)
      for (const ctx of [eng, client, keeper])
        await expect(buildExport(ctx, kind, { employeeId }), `${kind} ${ctx.role}`).rejects.toThrow(/FORBIDDEN/);
    await expect(buildExport(client, "store-movements", { projectId })).rejects.toThrow(/FORBIDDEN/);
    await expect(buildExport(keeper, "contractor-payments", { projectId })).rejects.toThrow(/FORBIDDEN/);
    await expect(buildExport(await ctxFor("ACCOUNTANT"), "audit", {})).rejects.toThrow(/FORBIDDEN/);
  });

  it("the projects list is the office's: field roles and the client are refused", async () => {
    for (const role of ["SITE_ENGINEER", "STOREKEEPER", "DESIGNER", "CLIENT"] as const)
      await expect(buildExport(await ctxFor(role), "projects", {}), role).rejects.toThrow(/FORBIDDEN/);
  });

  it("a draft invoice is listed but not added to the total", async () => {
    const client = await db.client.findFirstOrThrow({ where: { code: "CL-X-2" } });
    await db.invoice.create({
      data: {
        clientId: client.id,
        status: "DRAFT",
        subtotal: "900",
        total: "900",
        createdById: owner.userId,
        lines: { create: { description: "بند", qty: "1", unitPrice: "900", lineTotal: "900" } },
      },
    });
    const ws = await open((await buildExport(owner, "invoices", { clientId: client.id })).buf);
    expect(ws.getCell("G2").value).toBe(0);
    expect(ws.getCell("G3").value).toBe(0);
  });

  it("leaves costs out for who does not see them on the page", async () => {
    const headers = async (ctx: Ctx) =>
      (await open((await buildExport(ctx, "store-movements", { projectId })).buf)).getRow(1).values as string[];
    expect(await headers(owner)).toContain("التكلفة");
    expect(await headers(await ctxFor("STOREKEEPER"))).not.toContain("التكلفة");
  });

  it("store movements carry a signed base quantity that adds up to the balance", async () => {
    const region = await db.region.create({ data: { nameAr: "منطقة الحركات" } });
    const client = await db.client.create({
      data: { code: "CL-X-9", name: "عميل الحركات", phone: "01000000079", stage: "LEAD" },
    });
    const p = await db.project.create({
      data: {
        code: "PRJ-X-9",
        name: "مشروع الحركات",
        clientId: client.id,
        regionId: region.id,
        status: "ACTIVE",
        lat: "30.1",
        lng: "31.6",
      },
    });
    const store = await db.store.create({ data: { name: "مخزن الحركات", kind: "SITE", projectId: p.id } });
    const kg = await db.unit.create({ data: { code: "xkg", nameAr: "كيلو", nameEn: "kg" } });
    const bag = await db.unit.create({ data: { code: "xbag", nameAr: "شيكارة تصدير", nameEn: "bag" } });
    const m = await db.material.create({ data: { nameAr: "أسمنت التصدير", baseUnitId: kg.id } });
    await db.materialUnitConversion.create({
      data: { materialId: m.id, fromUnitId: bag.id, toUnitId: kg.id, factor: "50" },
    });
    const supplier = await db.supplier.create({ data: { name: "مورد التصدير" } });
    const move = (type: "RECEIPT" | "ISSUE", qty: string, unitId: string) =>
      stock.postMovement(owner, {
        projectId: p.id,
        type,
        materialId: m.id,
        qty,
        unitId,
        supplierId: supplier.id,
        reason: "اختبار",
        noPhotoReason: "اختبار",
        varianceReason: "مش في المقايسة",
      });
    // nothing is planned: the first receipt waits for the manager, then posts
    const first = await move("RECEIPT", "10", bag.id); // +500
    const v = await db.varianceRequest.findUniqueOrThrow({ where: { movementId: first.movementId } });
    const req = await db.approvalRequest.findFirstOrThrow({ where: { subjectId: v.id } });
    await decide(owner, { requestId: req.id, decision: "APPROVED" });
    await move("ISSUE", "200", kg.id); // -200
    const wrong = await move("ISSUE", "100", kg.id); // -100, then taken back
    await stock.reverseMovement(owner, { movementId: wrong.movementId, reason: "غلط" });
    await move("RECEIPT", "30", bag.id); // still waiting: moves nothing

    const ws = await open((await buildExport(owner, "store-movements", { projectId: p.id })).buf);
    const head = ws.getRow(1).values as string[];
    const at = (name: string) => head.indexOf(name);
    const rows: unknown[][] = [];
    ws.eachRow((r, n) => {
      if (n > 1) rows.push(r.values as unknown[]);
    });
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r[at("الوحدة الأساسية")] === "كيلو")).toBe(true);
    const signed = rows.reduce((sum, r) => sum + Number(r[at("الكمية بالوحدة الأساسية (+ دخل / − خرج)")]), 0);
    const balance = await db.stockBalance.findUniqueOrThrow({
      where: { storeId_materialId: { storeId: store.id, materialId: m.id } },
    });
    expect(signed).toBe(Number(balance.onHand));
    expect(signed).toBe(300);
    expect(rows.filter((r) => r[at("اتعكست")] === "أيوه")).toHaveLength(1);
    expect(rows.find((r) => r[at("بتعكس")])![at("بتعكس")]).toBe("صرف");
  });

  it("contractor payments export for the whole company, with the page's filters", async () => {
    const contractor = await db.contractor.create({ data: { name: "مقاول التصدير", trades: ["مباني"] } });
    const other = await db.contractor.create({ data: { name: "مقاول تاني", trades: ["مباني"] } });
    for (const [c, amount] of [
      [contractor, "100"],
      [other, "250"],
    ] as const) {
      const paid = await db.contractorPayment.create({
        data: {
          projectId,
          contractorId: c.id,
          amount,
          method: "CASH",
          paidAt: new Date("2026-12-10T09:00:00Z"),
          createdById: owner.userId,
        },
      });
      // the ledger check after the file wants the project's cost beside every payment
      await db.projectCostEntry.create({
        data: { projectId, source: "LABOR", sourceId: paid.id, amount, occurredAt: paid.paidAt },
      });
    }
    const names = async (params: Record<string, string>) => {
      const ws = await open((await buildExport(owner, "contractor-payments", params)).buf);
      const at = (ws.getRow(1).values as string[]).indexOf("المقاول");
      const out: string[] = [];
      ws.eachRow((r, n) => {
        const value = String((r.values as unknown[])[at] ?? "");
        if (n > 1 && value.startsWith("مقاول")) out.push(value);
      });
      return out.sort();
    };
    expect(await names({})).toEqual(["مقاول التصدير", "مقاول تاني"].sort());
    expect(await names({ contractor: contractor.id })).toEqual(["مقاول التصدير"]);
    expect(await names({ site: projectId, month: "2026-12" })).toHaveLength(2);
    expect(await names({ month: "2026-11" })).toEqual([]);
  });
});
