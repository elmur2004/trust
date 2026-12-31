/**
 * The database refuses what the services must never do (prisma/sql/constraints.sql, section "completion"): these tests
 * write straight to the tables, so a bug in a service can't get past them.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import * as stock from "@/modules/inventory/service";
import * as projects from "@/modules/projects/service";
import { buildAcceptedVersion } from "./fixtures/projects";
import { buildUser } from "./fixtures/users";

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const refused = async (p: Promise<unknown>, why: RegExp) => {
  const message = await p.then(
    () => "accepted",
    (e: Error) => e.message,
  );
  expect(message).toMatch(why);
};

describe("completion guards (real Postgres)", () => {
  let owner: Ctx;
  let manager: Ctx;
  let supplierId: string;

  const employee = (name = "موظف") =>
    db.employee.create({
      data: { code: `E-${randomUUID().slice(0, 8)}`, fullName: name, hireDate: day("2026-01-01") },
    });

  beforeAll(async () => {
    owner = { userId: (await buildUser(db, { role: "OWNER" })).id, role: "OWNER" };
    manager = { userId: (await buildUser(db, { role: "MANAGER" })).id, role: "MANAGER" };
    supplierId = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
  });

  it("a salary row is voided once with a reason, never edited or deleted, and one row counts per date", async () => {
    const e = await employee();
    const data = { employeeId: e.id, baseSalary: "50000", effectiveFrom: day("2026-12-01") };
    const wrong = await db.salaryHistory.create({ data });
    await refused(db.salaryHistory.create({ data }), /unique|salary_history_one_live/i);
    await refused(db.salaryHistory.update({ where: { id: wrong.id }, data: { baseSalary: "5000" } }), /immutable/);
    await refused(
      db.salaryHistory.update({ where: { id: wrong.id }, data: { voidedAt: new Date(), voidedById: owner.userId } }),
      /salary_history_void/,
    );
    const voided = { voidedAt: new Date(), voidedById: owner.userId, voidReason: "صفر زيادة" };
    await db.salaryHistory.update({ where: { id: wrong.id }, data: voided });
    await refused(db.salaryHistory.update({ where: { id: wrong.id }, data: voided }), /immutable/);
    await refused(db.salaryHistory.delete({ where: { id: wrong.id } }), /immutable/);
    await refused(db.salaryHistory.create({ data: { ...data, ...voided } }), /immutable/);
    await db.salaryHistory.create({ data: { ...data, baseSalary: "5000" } });
  });

  it("an approved overtime request can only be taken back, and the approval stays readable", async () => {
    const e = await employee();
    const row = { employeeId: e.id, workDate: day("2026-12-10"), minutes: 240, reason: "صب سقف" };
    await refused(db.overtimeRequest.create({ data: { ...row, status: "APPROVED" } }), /immutable/);
    const { id } = await db.overtimeRequest.create({ data: row });
    const approval = { status: "APPROVED" as const, decidedById: manager.userId, decidedAt: new Date() };
    await db.overtimeRequest.update({ where: { id }, data: approval });
    const back = {
      status: "CANCELLED" as const,
      cancelledAt: new Date(),
      cancelledById: owner.userId,
      cancelReason: "٤٠ مش ٢٤٠",
    };
    await refused(db.overtimeRequest.update({ where: { id }, data: { status: "CANCELLED" } }), /immutable/);
    await refused(db.overtimeRequest.update({ where: { id }, data: { ...back, minutes: 40 } }), /immutable/);
    await refused(
      db.overtimeRequest.update({ where: { id }, data: { ...back, decidedById: owner.userId } }),
      /immutable/,
    );
    await db.overtimeRequest.update({ where: { id }, data: back });
    expect(await db.overtimeRequest.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "CANCELLED",
      minutes: 240,
      decidedById: manager.userId,
    });
    await refused(db.overtimeRequest.update({ where: { id }, data: { status: "APPROVED" } }), /immutable/);
    await refused(db.overtimeRequest.delete({ where: { id } }), /immutable/);
  });

  it("a hand-corrected day: its own Cairo date, leaving after arriving, one live row, cancelled once", async () => {
    const e = await employee();
    // 09:00 and 17:00 in Cairo (UTC+2 in December)
    const row = {
      employeeId: e.id,
      workDate: day("2026-12-09"),
      inAt: new Date("2026-12-09T07:00:00Z"),
      outAt: new Date("2026-12-09T15:00:00Z"),
      reason: "الموبايل وقع في المية",
      createdById: manager.userId,
    };
    await refused(
      db.manualAttendance.create({ data: { ...row, workDate: day("2026-12-08") } }),
      /manual_attendance_times/,
    );
    await refused(db.manualAttendance.create({ data: { ...row, outAt: row.inAt } }), /manual_attendance_times/);
    await refused(
      db.manualAttendance.create({ data: { ...row, outAt: new Date("2026-12-10T08:00:00Z") } }),
      /manual_attendance_times/,
    );
    await refused(db.manualAttendance.create({ data: { ...row, reason: "  " } }), /manual_attendance_reason/);
    // 00:30 in Cairo belongs to the new day although UTC still says the day before
    const midnight = await db.manualAttendance.create({
      data: { ...row, workDate: day("2026-12-12"), inAt: new Date("2026-12-11T22:30:00Z"), outAt: null },
    });
    expect(midnight.id).toBeTruthy();
    const { id } = await db.manualAttendance.create({ data: row });
    await refused(db.manualAttendance.create({ data: row }), /unique|manual_attendance_one_live/i);
    await refused(db.manualAttendance.update({ where: { id }, data: { outAt: null } }), /immutable/);
    const cancel = { cancelledAt: new Date(), cancelledById: owner.userId, cancelReason: "يوم غلط" };
    await db.manualAttendance.update({ where: { id }, data: cancel });
    await refused(db.manualAttendance.update({ where: { id }, data: cancel }), /immutable/);
    await refused(db.manualAttendance.delete({ where: { id } }), /immutable/);
    await db.manualAttendance.create({ data: row });
  });

  it("a draft quotation can be cancelled; a cancelled one is final and keeps its number", async () => {
    const client = await db.client.create({
      data: { code: `CL-G-${randomUUID().slice(0, 6)}`, name: "عميل", phone: "01000000001" },
    });
    const number = `QT-G-${randomUUID().slice(0, 6)}`;
    const q = await db.quotation.create({ data: { number, clientId: client.id } });
    await refused(
      db.quotation.update({ where: { id: q.id }, data: { versionOfId: q.id } }),
      /quotation_not_own_version/,
    );
    await db.quotation.update({ where: { id: q.id }, data: { status: "CANCELLED" } });
    for (const status of ["DRAFT", "ACCEPTED"] as const)
      await refused(db.quotation.update({ where: { id: q.id }, data: { status } }), /immutable/);
    await refused(
      db.quotation.update({
        where: { id: q.id },
        data: { status: "SENT", sentAt: new Date(), contentHash: "x", billToNameSnapshot: "عميل" },
      }),
      /immutable/,
    );
    await refused(db.quotation.delete({ where: { id: q.id } }), /immutable/);
    await refused(db.quotation.create({ data: { number, clientId: client.id } }), /unique/i);
  });

  it("only a planned project with nothing on it is cancelled, for good, and frees its estimate", async () => {
    const f = await buildAcceptedVersion(db, manager, { qty: "10" });
    const make = () => projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
    const cancel = (id: string) => db.project.update({ where: { id }, data: { status: "CANCELLED" } });
    const first = await make();
    // money or goods on it: refused
    const invoice = await db.invoice.create({
      data: { clientId: f.client.id, projectId: first.projectId, createdById: owner.userId },
    });
    await refused(cancel(first.projectId), /invoices, stock or cost/);
    await db.invoice.delete({ where: { id: invoice.id } });
    await cancel(first.projectId);
    await refused(db.project.update({ where: { id: first.projectId }, data: { status: "PLANNED" } }), /is cancelled/);
    // the same accepted estimate starts another project, and only one
    const second = await make();
    expect(second.projectId).not.toBe(first.projectId);
    await expect(make()).rejects.toThrow();
    const engineer = await buildUser(db, { role: "SITE_ENGINEER" });
    await projects.addMember(manager, { projectId: second.projectId, userId: engineer.id, role: "SITE_ENGINEER" });
    await projects.setProjectStatus(manager, { projectId: second.projectId, to: "ACTIVE" });
    await refused(cancel(second.projectId), /only a planned project/);
  });

  it("nothing is invoiced on a cancelled project, also when both happen at once", async () => {
    const f = await buildAcceptedVersion(db, manager, { qty: "10" });
    const make = async () =>
      (await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" })).projectId;
    const cancel = (id: string) => db.project.update({ where: { id }, data: { status: "CANCELLED" } });
    const bill = (projectId: string | null) => ({
      clientId: f.client.id,
      projectId,
      createdById: owner.userId,
    });
    const first = await make();
    await cancel(first);
    await refused(db.invoice.create({ data: bill(first) }), /is cancelled; nothing is invoiced/);
    const loose = await db.invoice.create({ data: bill(null) });
    await refused(db.invoice.update({ where: { id: loose.id }, data: { projectId: first } }), /is cancelled/);
    // the invoice is written but not committed when the cancellation arrives: the cancellation waits, then refuses
    const second = await make();
    let written = () => {};
    let finish = () => {};
    const isWritten = new Promise<void>((r) => (written = r));
    const mayFinish = new Promise<void>((r) => (finish = r));
    const invoice = db.$transaction(
      async (tx) => {
        await tx.invoice.create({ data: bill(second) });
        written();
        await mayFinish;
      },
      { timeout: 30_000 },
    );
    await isWritten;
    const cancelled = refused(cancel(second), /invoices, stock or cost/);
    await new Promise((r) => setTimeout(r, 300));
    finish();
    await invoice;
    await cancelled;
    expect((await db.project.findUniqueOrThrow({ where: { id: second } })).status).toBe("PLANNED");
  });

  it("an approved month freezes pay facts; a phone or photo flag and a wrong device number wait for no one", async () => {
    const e = await employee();
    const other = await employee("صاحب الرقم");
    const on = (d: string) => new Date(`${d}T08:00:00Z`);
    const flag = (kind: "NEW_DEVICE" | "LATE_ARRIVAL", d: string) =>
      db.attendanceException.create({
        data: { employeeId: e.id, workDate: day(d), kind, dedupeKey: `${kind}:${randomUUID()}` },
      });
    const imported = await db.fingerprintImport.create({
      data: {
        fileName: "a.csv",
        fileSha256: randomUUID(),
        periodFrom: day("2025-03-01"),
        periodTo: day("2025-04-30"),
        rowCount: 2,
        importedById: manager.userId,
      },
    });
    const punch = (d: string) =>
      db.fingerprintRow.create({
        data: { importId: imported.id, employeeId: e.id, rawEmployeeRef: "15", punchedAt: on(d), raw: {} },
      });
    const [device, late] = [await flag("NEW_DEVICE", "2025-03-10"), await flag("LATE_ARRIVAL", "2025-03-10")];
    const [march, april] = [await punch("2025-03-10"), await punch("2025-04-10")];
    const run = await db.payrollRun.create({
      data: {
        periodYear: 2025,
        periodMonth: 3,
        periodFrom: day("2025-03-01"),
        periodTo: day("2025-03-31"),
        createdById: owner.userId,
        policyVersionId: (
          await db.policyVersion.create({ data: { versionNo: 7001, rules: [], createdById: owner.userId } })
        ).id,
      },
    });
    await db.$executeRawUnsafe(`ALTER TABLE "PayrollRun" DISABLE TRIGGER USER`);
    await db.$executeRaw`UPDATE "PayrollRun" SET "status" = 'DISPUTE_WINDOW', "disputeWindowEndsAt" = now(), "inputsHash" = 'x',
      "computedAt" = now(), "ownerApprovedById" = ${owner.userId}, "ownerApprovedAt" = now(),
      "accountantReviewedById" = ${owner.userId}, "accountantReviewedAt" = now(),
      "managerReviewedById" = ${owner.userId}, "managerReviewedAt" = now() WHERE "id" = ${run.id}`;
    await db.$executeRawUnsafe(`ALTER TABLE "PayrollRun" ENABLE TRIGGER USER`);

    const decided = {
      status: "DISMISSED" as const,
      resolutionKind: "DISMISS" as const,
      resolvedAt: new Date(),
      resolvedById: owner.userId,
    };
    await refused(
      db.attendanceException.update({ where: { id: late.id }, data: decided }),
      /immutable: AttendanceException/,
    );
    await refused(
      db.attendanceException.update({ where: { id: device.id }, data: { kind: "LATE_ARRIVAL" } }),
      /immutable/,
    );
    await db.attendanceException.update({ where: { id: device.id }, data: decided });
    await refused(flag("NEW_DEVICE", "2025-03-11"), /immutable/);
    // whose a punch is: put right in an open month, final in an approved one; the punch itself never changes
    const give = (id: string, employeeId: string | null) =>
      db.fingerprintRow.update({ where: { id }, data: { employeeId } });
    await give(april.id, null);
    await give(april.id, other.id);
    await refused(give(march.id, null), /immutable: fingerprint row/);
    await refused(
      db.fingerprintRow.update({ where: { id: april.id }, data: { punchedAt: on("2025-04-11") } }),
      /immutable/,
    );
    await refused(db.fingerprintRow.delete({ where: { id: april.id } }), /immutable/);
  });

  describe("supplier bills", () => {
    let projectId: string;
    let brick: string;
    let pcs: string;
    const receive = async (extra: Record<string, unknown> = {}) =>
      (
        await stock.postMovement(manager, {
          projectId,
          type: "RECEIPT",
          materialId: brick,
          unitId: pcs,
          qty: "5",
          unitCost: "100",
          supplierId,
          noPhotoReason: "اختبار",
          ...extra,
        })
      ).movementId;
    type Line = { movementId: string; amount: string; costBefore?: string; adjustment?: string };
    const bill = (total: string, lines: Line[], number: string | null = null, from = supplierId) =>
      db.$transaction(async (tx) => {
        const b = await tx.purchaseInvoice.create({
          data: { supplierId: from, number, date: day("2026-12-20"), total, createdById: owner.userId },
        });
        for (const l of lines) {
          const costBefore = l.costBefore ?? "500";
          await tx.purchaseInvoiceLine.create({
            data: {
              invoiceId: b.id,
              movementId: l.movementId,
              amount: l.amount,
              costBefore,
              adjustment: l.adjustment ?? String(Number(l.amount) - Number(costBefore)),
            },
          });
        }
        return b.id;
      });
    const voidBill = (id: string, withLines = true) =>
      db.$transaction(async (tx) => {
        const at = new Date();
        await tx.purchaseInvoice.update({
          where: { id },
          data: { voidedAt: at, voidedById: owner.userId, voidReason: "اتسجلت غلط" },
        });
        if (withLines)
          await tx.purchaseInvoiceLine.updateMany({
            where: { invoiceId: id },
            data: { voidedAt: at, voidValueDelta: "0" },
          });
      });

    beforeAll(async () => {
      const f = await buildAcceptedVersion(db, manager, { qty: "1000" });
      const p = await projects.createProject(manager, { fromVersionId: f.versionId, lat: "30.1", lng: "31.6" });
      const engineer = await buildUser(db, { role: "SITE_ENGINEER" });
      await projects.addMember(manager, { projectId: p.projectId, userId: engineer.id, role: "SITE_ENGINEER" });
      await projects.setProjectStatus(manager, { projectId: p.projectId, to: "ACTIVE" });
      projectId = p.projectId;
      brick = f.cat.materials.brick.id;
      pcs = f.cat.units.pcs!;
    });

    it("its lines never exceed it, are written with it, and each receipt is billed once", async () => {
      const [a, b] = [await receive(), await receive()];
      await refused(
        bill("900", [
          { movementId: a, amount: "500" },
          { movementId: b, amount: "500" },
        ]),
        /exceed its total/,
      );
      await refused(bill("500", [{ movementId: a, amount: "500", costBefore: "400" }]), /was posted at 500/);
      await refused(bill("500", [{ movementId: a, amount: "500", adjustment: "5" }]), /purchase_invoice_line_money/);
      await refused(bill("0", []), /purchase_invoice_total/);
      const id = await bill("1200", [{ movementId: a, amount: "500" }], "٧٧/أ");
      await refused(
        db.purchaseInvoiceLine.create({
          data: { invoiceId: id, movementId: b, amount: "500", costBefore: "500", adjustment: "0" },
        }),
        /already recorded/,
      );
      // adding the scan of the paper does not open the bill for another line
      const scan = await db.mediaAsset.create({
        data: {
          kind: "RECEIPT",
          storageKey: `t/${randomUUID()}`,
          mime: "image/webp",
          sizeBytes: 10,
          uploadedById: owner.userId,
        },
      });
      await refused(
        db.$transaction(async (tx) => {
          await tx.purchaseInvoice.update({ where: { id }, data: { assetId: scan.id } });
          await tx.purchaseInvoiceLine.create({
            data: { invoiceId: id, movementId: b, amount: "500", costBefore: "500", adjustment: "0" },
          });
        }),
        /already recorded/,
      );
      await refused(bill("500", [{ movementId: a, amount: "500" }]), /unique|one_live_per_receipt/i);
      await refused(bill("500", [], "٧٧/أ"), /unique|one_live_number/i);
      await refused(db.purchaseInvoice.update({ where: { id }, data: { total: "1" } }), /immutable/);
      await refused(db.purchaseInvoice.delete({ where: { id } }), /immutable/);
      // the same number is free again once the bill is void
      await refused(voidBill(id, false), /without its lines/);
      await voidBill(id);
      await refused(voidBill(id), /is void/);
      await voidBill(await bill("500", [{ movementId: a, amount: "500" }], "٧٧/أ"));
    });

    it("bills only what this supplier delivered and the company paid for", async () => {
      const mine = await receive();
      const other = (await db.supplier.create({ data: { name: `مورد ${randomUUID().slice(0, 5)}` } })).id;
      await refused(bill("500", [{ movementId: mine, amount: "500" }], null, other), /another supplier/);
      const gift = await receive({ clientSupplied: true, supplierId: null, unitCost: null });
      await refused(bill("500", [{ movementId: gift, amount: "500", costBefore: "0" }]), /the company bought/);
    });

    it("a credit note takes only the supplier's returns, and a bill none of them", async () => {
      const r = await receive();
      const back = (
        await stock.postMovement(manager, {
          projectId,
          type: "RETURN_TO_SUPPLIER",
          materialId: brick,
          unitId: pcs,
          qty: "1",
          supplierId,
          reason: "مكسور",
        })
      ).movementId;
      const left = (await db.stockMovement.findUniqueOrThrow({ where: { id: back } })).totalCost!.toFixed(2);
      const note = (movementId: string, costBefore: string, line = {}) =>
        db.purchaseInvoice.create({
          data: {
            supplierId,
            credit: true,
            date: day("2026-12-20"),
            total: "500",
            createdById: owner.userId,
            lines: { create: [{ movementId, credit: true, amount: costBefore, costBefore, adjustment: "0", ...line }] },
          },
        });
      await refused(note(r, "500"), /needs a posted return/);
      await refused(note(back, left, { credit: false }), /do not mix/);
      await refused(note(back, left, { adjustment: "5" }), /purchase_invoice_line_money/);
      await refused(bill("500", [{ movementId: back, amount: left, costBefore: left }]), /the company bought/);
      const { id } = await note(back, left);
      await voidBill(id);
    });

    it("a billed receipt is not reversed until its bill is void", async () => {
      const id = await receive();
      const b = await bill("500", [{ movementId: id, amount: "500" }]);
      const reverse = () => stock.reverseMovement(manager, { movementId: id, reason: "اتسجل مرتين" });
      await expect(reverse()).rejects.toThrow();
      expect(await db.stockMovement.count({ where: { reversesMovementId: id } })).toBe(0);
      await voidBill(b);
      await reverse();
      await refused(bill("500", [{ movementId: id, amount: "500" }]), /was reversed/);
    });
  });

  it("a client's file stays internal and off the sites; a checklist is a list", async () => {
    const client = await db.client.create({
      data: { code: `CL-G-${randomUUID().slice(0, 6)}`, name: "عميل", phone: "01000000002" },
    });
    const file = (extra: Record<string, unknown>) =>
      db.mediaAsset.create({
        data: {
          kind: "DOCUMENT",
          storageKey: `t/${randomUUID()}`,
          mime: "application/pdf",
          sizeBytes: 10,
          fileName: "plan.pdf",
          uploadedById: manager.userId,
          clientId: client.id,
          ...extra,
        } as Prisma.MediaAssetUncheckedCreateInput,
      });
    await refused(file({ visibility: "CLIENT_APPROVED" }), /media_client_file|violates/);
    const ok = await file({});
    await refused(db.mediaAsset.update({ where: { id: ok.id }, data: { fileName: "x.pdf" } }), /immutable/);
    await refused(db.mediaAsset.delete({ where: { id: ok.id } }), /immutable/);
    await refused(
      db.$executeRaw`INSERT INTO "TaskTemplate" ("id", "title", "checklist") VALUES ('x', 'x', '{"a":1}'::jsonb)`,
      /task_template_checklist_list|violates|null value/,
    );
  });
});
