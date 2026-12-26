/** The price grid's cell: every opening starts clean, so leaving the field saves what was typed (docs/modules/02). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PriceCell } from "../components/materials-screen";
import { find, render, reset } from "./hook-harness";

const h = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock("react", async (orig) => ({ ...(await orig<object>()), ...(await import("./hook-harness")).hookImpl }));
vi.mock("next-intl", async () => ({
  useTranslations: (await import("./hook-harness")).keyTranslator,
  useLocale: () => "ar",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../actions", () => ({ addMaterialPriceAction: h.add }));
vi.mock("@/lib/actions/use-action", () => ({
  useActionRunner: () => ({
    run: (fn: () => unknown, ok?: (r: unknown) => void) => (fn(), ok?.({ id: "p", unitPrice: "1", later: [] })),
    pending: false,
    error: null,
  }),
  useErrorText: () => () => "",
}));

const props = {
  material: { id: "m1", nameAr: "أسمنت", current: {}, scheduled: {} },
  region: { id: "r1", nameAr: "القاهرة" },
  canEdit: true,
  onLater: vi.fn(),
} as unknown as Parameters<typeof PriceCell>[0];

const draw = () => render(PriceCell, props);
const button = () => find(draw(), (e) => e.type === "button")[0];
const input = () => find(draw(), (e) => e.props.inputMode === "decimal")[0];
const type = (value: string) => input().props.onChange({ target: { value } });
const key = (k: string) => input().props.onKeyDown({ key: k, preventDefault: () => {} });
const sent = () => h.add.mock.calls.map((c) => (c[0] as { unitPrice: string }).unitPrice);

describe("price grid cell", () => {
  beforeEach(() => (reset(), h.add.mockClear()));

  it("saves on blur again after it was closed with Enter", () => {
    button().props.onClick();
    type("100");
    key("Enter");
    button().props.onClick();
    type("120");
    input().props.onBlur();
    expect(sent()).toEqual(["100", "120"]);
  });

  it("saves on blur again after it was closed with Esc", () => {
    button().props.onClick();
    type("100");
    key("Escape");
    button().props.onClick();
    type("130");
    input().props.onBlur(); // Tab leaves the field
    expect(sent()).toEqual(["130"]);
  });
});
