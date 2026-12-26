/** "Submit to the client" freezes what is on the screen: the typed header is saved first, or nothing is submitted. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { find, render, reset, settle, textOf } from "@/modules/catalog/__tests__/hook-harness";
import { ChangeOrderEditor } from "@/modules/projects/components/change-orders";

const h = vi.hoisted(() => ({ calls: [] as string[], header: vi.fn(), step: vi.fn(), errors: [] as string[] }));
vi.mock("react", async (orig) => ({
  ...(await orig<object>()),
  ...(await import("@/modules/catalog/__tests__/hook-harness")).hookImpl,
}));
vi.mock("next-intl", async () => ({
  useTranslations: (await import("@/modules/catalog/__tests__/hook-harness")).keyTranslator,
  useLocale: () => "ar",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/trust/confirm", () => ({ useConfirm: () => [async () => true, null] }));
vi.mock("@/lib/actions/use-action", () => ({
  useErrorText: () => () => "",
  useActionRunner: () => ({
    run: async (fn: () => Promise<{ ok: boolean; code?: string; data?: unknown }>, onOk?: (d: unknown) => void) => {
      const r = await fn();
      if (r.ok) onOk?.(r.data);
      else h.errors.push(r.code!);
    },
    pending: false,
    error: null,
  }),
}));
vi.mock("@/modules/projects/actions", () => ({
  updateChangeOrderHeaderAction: h.header,
  changeOrderStepAction: h.step,
}));

const co = {
  id: "co1",
  projectId: "p1",
  number: "CO-1",
  title: "تعديل",
  reason: null,
  rejectReason: null,
  status: "DRAFT",
  canEdit: true,
  supervisionPct: "10.00",
  subtotal: "0.00",
  supervisionAmount: "0.00",
  total: "0.00",
  planDelta: [],
  lines: [
    { id: "l1", descriptionAr: "بند", source: "CUSTOM", qtyDelta: "1", unit: "م", unitPrice: "1", lineTotal: "1" },
  ],
};
const draw = () => render(ChangeOrderEditor, { co: co as never, estimateLines: [] });
const submit = async () => {
  find(draw(), (e) => !!e.props.onClick && textOf(e.props.children) === "submit")[0].props.onClick();
  await settle();
};
const typePct = (supervisionPct: string) => {
  const form = find(draw(), (e) => e.type?.name === "HeaderForm")[0];
  form.props.onChange({ ...form.props.value, supervisionPct });
};

describe("submitting a change order with an unsaved header", () => {
  beforeEach(() => {
    reset();
    h.calls.length = 0;
    h.errors.length = 0;
    h.header.mockImplementation(async (i) => (h.calls.push(`header:${i.supervisionPct}`), { ok: true, data: {} }));
    h.step.mockImplementation(async (i) => (h.calls.push(i.step), { ok: true, data: {} }));
  });

  it("saves the typed supervision % first", async () => {
    typePct("12");
    await submit();
    expect(h.calls).toEqual(["header:12", "submit"]);
  });

  it("submits nothing when the save is refused", async () => {
    h.header.mockImplementation(async () => ({ ok: false, code: "VALIDATION" }));
    typePct("200");
    await submit();
    expect(h.calls).toEqual([]);
    expect(h.errors).toEqual(["VALIDATION"]);
  });

  it("submits straight away when nothing was typed", async () => {
    await submit();
    expect(h.calls).toEqual(["submit"]);
  });
});
