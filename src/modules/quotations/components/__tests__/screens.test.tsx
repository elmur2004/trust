import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ar from "@/i18n/messages/ar.json";
import type { QuotationDto } from "../../repo";
import { QuotationEditor } from "../quotation-editor";
import { QuotationsList } from "../quotations-list";

vi.mock("../../actions", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/quotations",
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

const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ar" messages={ar} timeZone="Africa/Cairo">
      {node}
    </NextIntlClientProvider>,
  );

const quotation = (over: Partial<QuotationDto>): QuotationDto => ({
  id: "q2",
  number: "QUO-2026-0002",
  status: "DRAFT",
  displayStatus: "DRAFT",
  client: { id: "c1", name: "أ. هاني", code: "CL-1", phone: "0100" },
  versionOf: null,
  validUntil: null,
  terms: null,
  discount: "0.00",
  discountReason: null,
  subtotal: "2500.00",
  total: "2500.00",
  editRevision: 1,
  sentAt: null,
  acceptedAt: null,
  rejectedAt: null,
  rejectReason: null,
  replacedBy: null,
  visit: null,
  invoices: [],
  lines: [
    {
      id: "l1",
      serviceId: "s1",
      description: "تصميم 3D",
      basis: "PER_M2",
      qty: "10",
      unitPrice: "250.0000",
      lineTotal: "2500.00",
    },
  ],
  ...over,
});
const editor = (over: Partial<QuotationDto>) =>
  html(<QuotationEditor initial={quotation(over)} services={[]} canInvoice canManageFinance />);
const original = { id: "q1", number: "QUO-2026-0001", status: "SENT" as const, replacedBy: null };

describe("quotation screens", () => {
  it("a draft can be sent or discarded and says what it will replace, or why it won't", () => {
    const draft = editor({ versionOf: original });
    for (const text of ["ابعت للعميل", "إلغاء المسودة", "هيحل محل الكوتيشن القديم", "م²"])
      expect(draft).toContain(text);
    expect(editor({ versionOf: { ...original, status: "ACCEPTED" } })).toContain("العميل وافق على الكوتيشن القديم");
  });

  it("a discarded draft offers nothing to change; a paid one says so and opens its invoice", () => {
    const cancelled = editor({ status: "CANCELLED", displayStatus: "CANCELLED" });
    expect(cancelled).toContain("مسودة ملغية");
    for (const text of ["ابعت للعميل", "إلغاء المسودة", "نسخة جديدة", "سجّل رد العميل"])
      expect(cancelled).not.toContain(text);
    const paid = editor({
      status: "INVOICED",
      displayStatus: "PAID",
      invoices: [{ id: "i1", number: "INV-2026-0001", status: "PAID", total: "2500.00" }],
    });
    expect(paid).toContain("اتدفعت");
    expect(paid).toContain('href="/finance/invoices/i1"');
  });

  it("the list shows part paid and links the chip to the invoice", () => {
    const out = html(
      <QuotationsList
        pageNo={1}
        page={{
          total: 1,
          pageSize: 30,
          rows: [
            {
              id: "q1",
              number: "QUO-2026-0001",
              status: "PARTIAL",
              invoice: { id: "i1", number: "INV-2026-0001" },
              total: "2500.00",
              createdAt: "2026-12-01T10:00:00.000Z",
              validUntil: null,
              client: { id: "c1", name: "أ. هاني" },
            },
          ],
        }}
      />,
    );
    expect(out).toContain("اتدفع جزء");
    expect(out).toContain('href="/finance/invoices/i1"');
  });
});
