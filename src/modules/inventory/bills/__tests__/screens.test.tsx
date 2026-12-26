/** The supplier bill screens as a person sees them (Arabic). */
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import { BillForm } from "../components/bill-form";
import { BillsScreen, monthName } from "../components/bills-list";
import type { SupplierReceipt } from "../repo";

vi.mock("next/navigation", () => ({
  usePathname: () => "/finance/bills",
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

const receipt: SupplierReceipt = {
  id: "mv1",
  material: "أسمنت",
  qty: "5.000",
  unit: "شيكارة",
  supplier: { id: "s1", name: "مورد الأمل" },
  site: { id: "p1", code: "PRJ-1", name: "فيلا" },
  date: "2026-12-20",
  cost: "500.00",
  baseUnit: "كيلو",
  takenBack: [],
};

const form = (picked: string | null, cost = "500.00", takenBack: SupplierReceipt["takenBack"] = []) =>
  render(
    <BillForm
      suppliers={[{ id: "s1", name: "مورد الأمل" }]}
      today="2026-12-23"
      initial={{ supplierId: "s1", receipts: [{ ...receipt, cost, takenBack }], picked }}
    />,
  );

const screen = (canManage: boolean) =>
  render(
    <BillsScreen
      tab="receipts"
      bills={null}
      receipts={{ rows: [receipt], total: 1, pageSize: 30 }}
      waiting={1}
      page={1}
      choices={{ suppliers: [], sites: [], months: ["2026-12"] }}
      query=""
      canManage={canManage}
    />,
  );

describe("new bill", () => {
  it("proposes the posted cost for the receipt it was opened from, and nothing for one without a price", () => {
    expect(form("mv1")).toMatch(/id="amount-mv1"[^>]*value="500.00"/);
    expect(form("mv1", "0.00")).toMatch(/id="amount-mv1"[^>]*value=""/);
    expect(form(null)).not.toContain('id="amount-mv1"');
  });

  it("proposes the price of what stayed after a supplier return, and says what went back", () => {
    const back = form("mv1", "500.00", [{ day: "2026-12-21", qty: "50.000", cost: "100.00" }]);
    expect(back).toMatch(/id="amount-mv1"[^>]*value="400.00"/);
    expect(back).toContain("المورد خد منه 50 كيلو مرتجع");
    // a return after the bill's day is not on the paper
    const later = form("mv1", "500.00", [{ day: "2026-12-24", qty: "50.000", cost: "100.00" }]);
    expect(later).toMatch(/id="amount-mv1"[^>]*value="500.00"/);
    expect(later).not.toContain("المورد خد منه");
  });
});

describe("receipts without a bill", () => {
  it("shows the count and offers billing only to who records bills", () => {
    expect(screen(true)).toContain("/finance/bills/new?supplier=s1&amp;receipt=mv1");
    expect(screen(false)).not.toContain("/finance/bills/new");
    expect(screen(false)).toContain(ar.supplierBills.tabReceipts);
    expect(monthName("2026-12")).toContain("2026");
  });
});
