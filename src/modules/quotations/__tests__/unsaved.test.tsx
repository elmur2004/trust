/** Sending freezes what is on the screen: typed and not yet saved fields are saved first, or nothing is sent. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { find, render, reset, settle, textOf } from "@/modules/catalog/__tests__/hook-harness";
import { QuotationEditor } from "../components/quotation-editor";

const h = vi.hoisted(() => ({
  calls: [] as string[],
  header: vi.fn(),
  line: vi.fn(),
  send: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react", async (orig) => ({
  ...(await orig<object>()),
  ...(await import("@/modules/catalog/__tests__/hook-harness")).hookImpl,
}));
vi.mock("next-intl", async () => ({
  useTranslations: (await import("@/modules/catalog/__tests__/hook-harness")).keyTranslator,
  useLocale: () => "ar",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: h.error } }));
vi.mock("@/components/trust/confirm", () => ({ useConfirm: () => [async () => true, null] }));
vi.mock("@/lib/actions/use-action", () => ({
  useErrorText: () => (r: { code: string }) => r.code,
  useActionRunner: () => ({ run: vi.fn(), pending: false, error: null }),
}));
vi.mock("@/modules/finance/actions", () => ({}));
vi.mock("../actions", () => ({
  updateQuotationHeaderAction: h.header,
  updateQuotationLineAction: h.line,
  sendQuotationAction: h.send,
}));

const q = {
  id: "q1",
  number: "QUO-1",
  status: "DRAFT",
  displayStatus: "DRAFT",
  client: { id: "c", name: "عميل" },
  versionOf: null,
  validUntil: null,
  terms: null,
  discount: "0.00",
  discountReason: null,
  subtotal: "1500.00",
  total: "1500.00",
  editRevision: 1,
  rejectReason: null,
  replacedBy: null,
  invoices: [],
  lines: [{ id: "l1", description: "تصميم", basis: "FIXED", qty: "1", unitPrice: "1500.0000", lineTotal: "1500.00" }],
};
const draw = () =>
  render(QuotationEditor, { initial: q as never, services: [], canInvoice: false, canManageFinance: false });
const headerForm = () => find(draw(), (e) => e.type?.name === "HeaderForm")[0];
const send = async () => {
  find(draw(), (e) => !!e.props.onClick && textOf(e.props.children) === "send")[0].props.onClick();
  await settle();
};

describe("sending a quotation with unsaved fields", () => {
  beforeEach(() => {
    reset();
    h.calls.length = 0;
    h.error.mockClear();
    h.line.mockImplementation(async () => (h.calls.push("line"), { ok: true, data: { ...q, editRevision: 2 } }));
    h.header.mockImplementation(
      async (i) => (h.calls.push(`header@${i.expectedRevision}:${i.discount}:${i.terms}`), { ok: true, data: q }),
    );
    h.send.mockImplementation(async () => (h.calls.push("send"), { ok: true, data: { ...q, status: "SENT" } }));
  });

  it("saves the typed line and header, then sends", async () => {
    const price = find(draw(), (e) => e.props["aria-label"] === "unitPrice — تصميم")[0];
    price.props.onChange({ target: { value: "1600" } });
    const form = headerForm();
    form.props.onChange({ ...form.props.value, discount: "100", terms: "نقدي" });
    await send();
    expect(h.calls).toEqual(["line", "header@2:100:نقدي", "send"]);
  });

  it("sends nothing when the save is refused, and says why", async () => {
    h.header.mockImplementation(async () => ({ ok: false, code: "DISCOUNT_REASON", messageAr: "" }));
    const form = headerForm();
    form.props.onChange({ ...form.props.value, discount: "100" });
    await send();
    expect(h.calls).toEqual([]);
    expect(h.error).toHaveBeenCalledWith("DISCOUNT_REASON");
  });

  it("sends straight away when nothing is unsaved", async () => {
    await send();
    expect(h.calls).toEqual(["send"]);
  });
});
