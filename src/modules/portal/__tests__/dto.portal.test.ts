import { describe, expect, it } from "vitest";
import { expectPortalSafe, findForbiddenKeys } from "@/test/portal-safety";
import { toPortalPhoto, toPortalProject, toPortalQuotation, toPortalSentEstimate } from "../dto.portal";

/** A full Project row as the DB returns it, plus joined internals, to prove the whitelist drops them. */
const fullRow = {
  id: "p1",
  code: "PRJ-2026-0001",
  name: "فيلا الشروق",
  status: "ACTIVE" as const,
  clientId: "c1",
  estimateId: "e1",
  acceptedVersionId: "v1",
  regionId: "r1",
  address: "الشروق، الحي التاسع",
  lat: "30.1234567",
  lng: "31.6123456",
  radiusM: 100,
  polygon: null,
  startDate: new Date("2026-10-01T00:00:00Z"),
  plannedEndDate: new Date("2027-03-01T00:00:00Z"),
  handedOverAt: null,
  createdAt: new Date(),
  costEntries: [{ amount: "5000.00", source: "STOCK" }],
  internalNotes: "العميل بيتأخر في الدفع",
  supervisionPct: "15",
  contractorAssignments: [{ contractorId: "k1", laborRate: "120.0000" }],
};

describe("toPortalProject", () => {
  it("returns only whitelisted fields", () => {
    expect(toPortalProject(fullRow)).toMatchInlineSnapshot(`
      {
        "code": "PRJ-2026-0001",
        "handedOverAt": null,
        "id": "p1",
        "name": "فيلا الشروق",
        "plannedEndDate": "2027-03-01",
        "startDate": "2026-10-01",
        "status": "ACTIVE",
      }
    `);
  });

  it("never exposes internal keys", () => {
    expect(() => expectPortalSafe(toPortalProject(fullRow))).not.toThrow();
  });
});

describe("toPortalPhoto", () => {
  it("carries the words published for the client, never the photo's own note", () => {
    const photo = { id: "m1", takenAt: new Date("2026-12-20T08:00:00Z"), caption: "الحيطة مايلة، المقاول غلط" };
    expect(toPortalPhoto({ ...photo, publication: null }).caption).toBeNull();
    expect(toPortalPhoto({ ...photo, publication: { caption: "محارة الصالة" } }).caption).toBe("محارة الصالة");
  });
});

describe("the client's own documents", () => {
  const row = {
    id: "q1",
    number: "QUO-2026-0001",
    status: "INVOICED",
    sentAt: new Date("2026-12-20T22:30:00Z"),
    validUntil: null,
    total: "1500",
    invoices: [{ status: "PARTIALLY_PAID" }],
    discount: "100",
    discountReason: "عميل قديم",
    clientId: "c1",
    contentHash: "x",
  };

  it("a quotation carries its number, status, date and total, nothing about how it was priced", () => {
    expect(toPortalQuotation(row)).toEqual({
      id: "q1",
      number: "QUO-2026-0001",
      status: "PARTIAL",
      date: "2026-12-21",
      validUntil: null,
      total: "1500.00",
    });
  });

  it("a sent estimate has quantities and the total: no line prices, discount reason or internal notes", () => {
    const dto = toPortalSentEstimate(
      {
        ...row,
        versionNo: 2,
        titleSnapshot: null,
        grandTotal: "90000",
        estimate: { number: "EST-2026-0001", title: "فيلا" },
        sections: [
          { titleAr: "محارة", lines: [{ descriptionSnapshotAr: "محارة حوائط", qty: "40.000", unitSnapshot: "m2" }] },
        ],
      },
      () => "م²",
    );
    expect(dto).toMatchObject({ title: "فيلا", versionNo: 2, total: "90000.00" });
    expect(dto.sections[0]!.lines).toEqual([{ description: "محارة حوائط", qty: "40", unit: "م²" }]);
    expect(() => expectPortalSafe(dto)).not.toThrow();
  });

  it("the scanner catches a discount reason or another record's client", () => {
    expect(findForbiddenKeys({ discountReason: "x", clientId: "c2" })).toHaveLength(2);
  });
});

describe("portal safety scanner", () => {
  it("detects nested forbidden keys", () => {
    expect(findForbiddenKeys(fullRow)).toEqual(
      expect.arrayContaining([
        "$.lat",
        "$.lng",
        "$.radiusM",
        "$.polygon",
        "$.costEntries",
        "$.internalNotes",
        "$.supervisionPct",
        "$.contractorAssignments",
        "$.contractorAssignments[0].laborRate",
      ]),
    );
  });

  it("throws on leaks", () => {
    expect(() => expectPortalSafe({ lines: [{ unitCost: "1" }] })).toThrow(/unitCost/);
  });
});

describe("phase 7 portal DTOs", () => {
  it("invoice, payment, lock card, message and cards carry only whitelisted fields", async () => {
    const { toPortalInvoice, toPortalPayment, toPortalLock, toPortalMessage, toPortalCard } =
      await import("../dto.portal");
    const inv = toPortalInvoice({
      id: "i1",
      number: "INV-2026-0001",
      issueDate: new Date("2026-11-01T00:00:00Z"),
      dueDate: new Date("2026-11-08T00:00:00Z"),
      status: "PARTIALLY_PAID",
      total: "10000.00",
      paidAmount: "4000.00",
      lines: [{ description: "دفعة التعاقد", qty: "1", unitPrice: "10000.0000", lineTotal: "10000.00" }],
      // internals a careless caller might pass along
      ...({ createdById: "u1", voidReason: null, quotationId: "q1", costTotal: "7000" } as object),
    } as Parameters<typeof toPortalInvoice>[0]);
    expect(inv).toMatchInlineSnapshot(`
      {
        "dueDate": "2026-11-08",
        "id": "i1",
        "issueDate": "2026-11-01",
        "lines": [
          {
            "description": "دفعة التعاقد",
            "lineTotal": "10000.00",
            "qty": "1",
            "unitPrice": "10000.00",
          },
        ],
        "number": "INV-2026-0001",
        "open": "6000.00",
        "paid": "4000.00",
        "status": "PARTIALLY_PAID",
        "total": "10000.00",
      }
    `);
    expectPortalSafe(inv, { allow: ["unitPrice"] }); // the client's own invoice price, as on the PDF
    const pay = toPortalPayment({
      id: "p1",
      receivedAt: new Date("2026-11-05T10:00:00Z"),
      method: "INSTAPAY",
      // 9000 was received; 4000 of it went to this project's invoice (twice: 3000, then 1000 of its credit)
      allocations: [
        { amount: "3000.00", invoice: { number: "INV-2026-0001" } },
        { amount: "1000.00", invoice: { number: "INV-2026-0001" } },
      ],
      ...({ amount: "9000.00", recordedById: "u2", reference: "internal-ref" } as object),
    } as Parameters<typeof toPortalPayment>[0]);
    expect(Object.keys(pay).sort()).toEqual(["amount", "date", "id", "invoices", "method"]);
    expect([pay.amount, pay.invoices]).toEqual(["4000.00", ["INV-2026-0001"]]);
    const lock = toPortalLock({
      invoice: { id: "i1", number: "INV-2026-0001", total: "10000.00", paidAmount: "4000.00", dueDate: null },
      message: "برجاء السداد",
      instructions: "InstaPay: trust@instapay",
    });
    expect(lock).toEqual({
      invoiceId: "i1",
      invoiceNumber: "INV-2026-0001",
      amountDue: "6000.00",
      dueDate: null,
      message: "برجاء السداد",
      instructions: "InstaPay: trust@instapay",
    });
    const msg = toPortalMessage(
      {
        id: "m1",
        authorId: "u1",
        author: { name: "م. محمود" },
        body: "تمام",
        card: { type: "photos_published", count: 3, caption: "محارة", publicationId: "pub1", internalNote: "x" },
        createdAt: new Date("2026-11-05T10:00:00Z"),
        editedAt: null,
        deletedAt: null,
        media: [{ id: "a1" }],
      },
      "u9",
    );
    expect(msg.card).toEqual({ type: "photos_published", count: 3, caption: "محارة" });
    expectPortalSafe(msg);
    expect(toPortalCard({ type: "cost_breakdown", total: "1" })).toBeNull();
  });
});
