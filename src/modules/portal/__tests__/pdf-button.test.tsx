/** A PDF the lock refuses says why, as the page does, instead of a general failure. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { find, render, reset, settle } from "@/modules/catalog/__tests__/hook-harness";
import { PortalPdfButton } from "../components/pdf-button";

const h = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("react", async (orig) => ({
  ...(await orig<object>()),
  ...(await import("@/modules/catalog/__tests__/hook-harness")).hookImpl,
}));
vi.mock("next-intl", async () => ({
  useTranslations: (await import("@/modules/catalog/__tests__/hook-harness")).keyTranslator,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: h.error }) }));

const click = async (status: number) => {
  vi.stubGlobal("window", { open: () => ({ close: () => {}, location: {} }) });
  vi.stubGlobal("fetch", async () => ({ status }));
  const tree = render(PortalPdfButton, { url: "/api/pdf/estimate/x", label: "pdf" });
  find(tree, (e) => "onClick" in e.props)[0].props.onClick();
  await settle();
};

describe("portal PDF button", () => {
  beforeEach(() => (reset(), h.error.mockClear()));

  it("says what is due when the portal lock refuses the file, and fails generally otherwise", async () => {
    await click(423);
    expect(h.error).toHaveBeenLastCalledWith("documentsLocked");
    await click(500);
    expect(h.error).toHaveBeenLastCalledWith("failed");
  });
});
