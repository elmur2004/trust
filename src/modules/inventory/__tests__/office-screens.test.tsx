/** The office screens of the site stores, rendered as a person sees them (Arabic, per role). */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import { canOpenPath } from "@/lib/auth/routing";
import { InventoryOverview, type OverviewProps } from "../components/overview";
import { StoreTab, type StoreTabProps } from "../components/store-tab";
import { holdings } from "../holdings";
import { inventoryTab, siteStoreHref } from "../links";
import type { MovementRow, PurchaseRequestRow, StoreRow } from "../repo";

vi.mock("next/navigation", () => ({
  usePathname: () => "/projects/p1/store",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("../actions", () => ({}));

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

const row: StoreRow = {
  materialId: "m1",
  name: "أسمنت",
  unit: "شيكارة",
  planned: "100.000",
  revised: "100.000",
  received: "40.000",
  issued: "0.000",
  returned: "0.000",
  onHand: "40.000",
  remaining: "60.000",
  variance: "0.000",
  percent: "40.0",
  inPlan: true,
  over: false,
  low: false,
  plannedUnitCost: null,
};

const movement: MovementRow = {
  id: "mv1",
  type: "RECEIPT",
  status: "REJECTED",
  qty: "5.000",
  unit: "شيكارة",
  qtyBase: "5.000",
  baseUnit: "شيكارة",
  material: "أسمنت",
  materialId: "m1",
  party: "مورد الأمل",
  otherSite: null,
  reason: "من غير صورة: الكاميرا بايظة",
  reversesType: null,
  reversed: false,
  variance: { overQty: "2.000", reason: "دفعة واحدة", status: "REJECTED", note: "الكمية غلط" },
  photoIds: ["photo1"],
  signatureId: "sig1",
  by: "م. شيماء",
  occurredAt: "2026-12-20T09:00:00.000Z",
  totalCost: null,
  bill: null,
  canReverse: false,
};

const request: PurchaseRequestRow = {
  id: "r1",
  status: "APPROVED",
  returned: false,
  mine: false,
  complete: false,
  neededBy: null,
  note: null,
  decisionNote: "هات على دفعتين",
  createdAt: "2026-12-19T09:00:00.000Z",
  lines: [
    {
      materialId: "m1",
      unitId: "u1",
      material: "أسمنت",
      qty: "50.000",
      unit: "شيكارة",
      received: "20.000",
      remaining: "30.000",
      overPlan: false,
      reason: null,
    },
  ],
};

const tab = (over: Partial<StoreTabProps> = {}) =>
  render(
    <StoreTab
      projectId="p1"
      filter="all"
      rows={[row]}
      totalRows={1}
      material={null}
      history={{ rows: [movement], total: 1, pageSize: 50 }}
      pageNo={1}
      incoming={[]}
      requests={[request]}
      parties={{ suppliers: [], contractors: [] }}
      targets={[]}
      can={{ move: true, adjust: false, transfer: true, request: true, approve: true, money: false }}
      {...over}
    />,
  );

describe("store tab", () => {
  it("opens a material's own history from its name, and shows a chip that removes it", () => {
    expect(tab()).toContain('href="?filter=all&amp;material=m1#history"');
    const one = tab({ material: { id: "m1", name: "أسمنت" } });
    expect(one).toContain("حركات أسمنت");
    expect(one).toContain('aria-label="عرض حركات كل الخامات"');
  });

  it("shows the photo, the signature, why there is no photo and what the manager said", () => {
    const html = tab();
    expect(html).toContain("/api/media/photo1?thumb=1");
    expect(html).toContain("/api/media/sig1?thumb=1");
    expect(html).toContain("من غير صورة: الكاميرا بايظة");
    expect(html).toContain("دفعة واحدة");
    expect(html).toContain("الكمية غلط");
  });

  it("shows a billed receipt's bill number and final cost", () => {
    const billed = {
      ...movement,
      status: "POSTED" as const,
      bill: { id: "b1", credit: false, number: "77", cost: "1234.00" },
    };
    const html = tab({ history: { rows: [billed], total: 1, pageSize: 50 } });
    expect(html).toContain('href="/finance/bills/b1"');
    expect(html).toContain("على فاتورة مورد رقم 77");
    expect(html).toContain("1,234.00");
  });

  it("shows a request's received against requested, the decision note and a receive button", () => {
    const html = tab();
    expect(html).toContain("هات على دفعتين");
    expect(html).toContain("وصل 20 من 50 شيكارة");
    expect(html).toContain("استلم من الطلب ده");
    expect(
      tab({ can: { move: false, adjust: false, transfer: false, request: false, approve: false, money: false } }),
    ).not.toContain("استلم من الطلب ده");
  });

  it("on a handed-over site offers no receipt or new request, and says why", () => {
    const html = tab({
      handedOver: true,
      incoming: [{ id: "t1", material: "رمل", qty: "5.000", unit: "م³", from: "PRJ-2", reason: null }],
    });
    expect(html).toContain("المشروع اتسلّم");
    expect(html).not.toContain("استلم من الطلب ده");
    expect(html).not.toContain("طلب خامات");
    expect(html).not.toContain("تأكيد الاستلام");
    expect(html).toContain("رفض الاستلام");
    expect(html).toContain("تسجيل حركة");
    expect(tab()).not.toContain("المشروع اتسلّم");
  });

  it("says a filter matched nothing instead of saying the plan is empty", () => {
    const filtered = tab({ filter: "over", rows: [] });
    expect(filtered).toContain("مفيش خامات بالعرض ده");
    expect(filtered).toContain("كل الخامات");
    expect(filtered).not.toContain("مفيش خامات في خطة المخزن");
    expect(tab({ rows: [], totalRows: 0 })).toContain("مفيش خامات في خطة المخزن");
  });
});

const project = { id: "p1", code: "PRJ-1", name: "فيلا", status: "ACTIVE" as const };
const lists: OverviewProps["list"][] = [
  {
    tab: "stores",
    rows: [{ storeId: "s1", name: "مخزن الفيلا", project, materials: 3, pendingVariances: 1, pendingTransfers: 1 }],
  },
  {
    tab: "requests",
    total: 1,
    rows: [
      {
        id: "r1",
        project,
        state: "waiting",
        createdAt: "2026-12-19T09:00:00.000Z",
        neededBy: null,
        by: "م. شيماء",
        decisionNote: null,
        lines: [{ material: "أسمنت", qty: "50.000", unit: "شيكارة", overPlan: false }],
      },
    ],
  },
  {
    tab: "transfers",
    total: 1,
    rows: [
      {
        id: "t1",
        from: project,
        to: { ...project, id: "p2" },
        material: "أسمنت",
        qty: "5.000",
        unit: "شيكارة",
        status: "PENDING_APPROVAL",
        held: false,
        occurredAt: "2026-12-19T09:00:00.000Z",
      },
    ],
  },
  {
    tab: "variances",
    total: 1,
    rows: [
      {
        id: "v1",
        project,
        material: "أسمنت",
        type: "RECEIPT",
        qty: "5.000",
        unit: "شيكارة",
        overQty: "2.000",
        baseUnit: "شيكارة",
        overCost: null,
        reason: "دفعة واحدة",
        movementReason: null,
        status: "PENDING",
        decisionNote: null,
        photoIds: ["photo1"],
        signatureId: null,
        occurredAt: "2026-12-19T09:00:00.000Z",
      },
    ],
  },
];
const counts = {
  stores: { all: 1, waiting: 1 },
  requests: { waiting: 1, returned: 0, approved: 0, rejected: 0, cancelled: 0, all: 1 },
  transfers: { waiting: 1, received: 0, rejected: 0, all: 1 },
  variances: { waiting: 1, approved: 0, rejected: 0, cancelled: 0, all: 1 },
};
const overview = (role: OverviewProps["role"], list: OverviewProps["list"], status = "all") =>
  render(<InventoryOverview role={role} counts={counts} status={status} page={1} pageSize={50} list={list} />);
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!.replaceAll("&amp;", "&"));

describe("/inventory", () => {
  it("has the four tabs with counts, and a status filter with counts", () => {
    const html = overview("MANAGER", lists[1]!);
    for (const label of ["المخازن", "طلبات الشراء", "التحويلات", "الزيادة عن الخطة"]) expect(html).toContain(label);
    expect(hrefs(html)).toContain("/inventory?tab=requests&status=returned");
  });

  it("never gives a storekeeper a link that bounces", () => {
    for (const list of lists) {
      const links = hrefs(overview("STOREKEEPER", list)).filter((h) => !h.startsWith("/api/media/"));
      expect(links.length).toBeGreaterThan(0);
      for (const h of links) expect(canOpenPath("STOREKEEPER", h.split("?")[0]!), h).toBe(true);
      expect(links.some((h) => h.startsWith("/field/store?project="))).toBe(true);
    }
  });

  it("sends the office to the project's store", () => {
    expect(hrefs(overview("OWNER", lists[2]!))).toContain("/projects/p2/store?tab=incoming");
    expect(siteStoreHref("MANAGER", "p1", "requests")).toBe("/projects/p1/store?tab=requests");
    expect(siteStoreHref("STOREKEEPER", "p1", "movements")).toBe("/field/store?project=p1&tab=movements");
  });

  it("opens the tab an old notification address names", () => {
    expect(inventoryTab("movements")).toBe("variances");
    expect(inventoryTab("incoming")).toBe("transfers");
    expect(inventoryTab("requests")).toBe("requests");
    expect(inventoryTab(undefined)).toBe("stores");
  });

  it("says a status matched nothing and offers to show everything", () => {
    const html = overview("MANAGER", { tab: "requests", total: 0, rows: [] }, "rejected");
    expect(html).toContain("مفيش حاجة بالحالة دي");
    expect(hrefs(html)).toContain("/inventory?tab=requests&status=all");
  });
});

describe("what a transfer can list", () => {
  it("is everything the source store holds, found however the name is spelled, with no limit", () => {
    const list = Array.from({ length: 70 }, (_, i) => ({
      id: `m${i}`,
      name: i ? `خامة ${i}` : "إسمنت أبيض",
      inPlan: false,
      onHand: i === 1 ? "0.000" : "3.000",
      units: [{ id: "u", name: "قطعة", factor: "1" }],
    }));
    expect(holdings(list, "")).toHaveLength(69);
    expect(holdings(list, "اسمنت").map((m) => m.id)).toEqual(["m0"]);
  });
});
