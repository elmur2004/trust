/** Correcting a pending spend: its own site is chosen, even when the engineer is no longer on it. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { find, render, reset, textOf } from "@/modules/catalog/__tests__/hook-harness";
import { SpendSheet } from "../components/field-custody";

vi.mock("react", async (orig) => ({
  ...(await orig<object>()),
  ...(await import("@/modules/catalog/__tests__/hook-harness")).hookImpl,
}));
vi.mock("next-intl", async () => ({
  useTranslations: (await import("@/modules/catalog/__tests__/hook-harness")).keyTranslator,
  useLocale: () => "ar",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/field/kept-notice", () => ({ KeptNotice: () => null, useRefusalText: () => () => "" }));

const projects = [{ id: "b", name: "موقع ب", code: "B" }];
const editing = {
  id: "t1",
  amount: "100.00",
  category: "نقل",
  note: null,
  photoId: null,
  project: { id: "a", name: "موقع أ" },
} as never;

const draw = (extra: object) =>
  render(SpendSheet, { open: true, onClose: () => {}, onDone: () => {}, projects, categories: ["نقل"], ...extra });
const select = (tree: unknown) => find(tree, (e) => e.props.id === "sp-proj" && "value" in e.props)[0];

describe("spend form", () => {
  beforeEach(reset);

  it("keeps the spend's own site selected and offered after the engineer left it", () => {
    const s = select(draw({ editing }));
    expect(s.props.value).toBe("a");
    const options = find(s, (e) => e.type === "option");
    expect(options.map((o) => o.props.value)).toEqual(["a", "b"]);
    expect(textOf(options[0].props.children)).toContain("leftSite");
  });

  it("starts a new spend on the engineer's first site, with no selector for one site", () => {
    expect(select(draw({}))).toBeUndefined();
  });
});
