/** Submitting an estimate for review freezes what is on the screen, a typed supervision % included. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { find, render, reset, settle, textOf } from "@/modules/catalog/__tests__/hook-harness";
import { HeaderBar } from "../components/editor/estimate-editor";
import { saveThenFreeze, type Unsaved } from "../components/editor/unsaved";

const h = vi.hoisted(() => ({ submit: vi.fn(), ctx: null as unknown }));
vi.mock("react", async (orig) => ({
  ...(await orig<object>()),
  ...(await import("@/modules/catalog/__tests__/hook-harness")).hookImpl,
}));
vi.mock("next-intl", async () => ({
  useTranslations: (await import("@/modules/catalog/__tests__/hook-harness")).keyTranslator,
  useLocale: () => "ar",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("../actions", () => ({ submitForReviewAction: h.submit }));
vi.mock("../components/editor/context", () => ({ useEditor: () => h.ctx, Ctx: {} }));

const ok = (data: unknown = {}) => ({ ok: true as const, data });
const refused = { ok: false as const, code: "STALE", messageAr: "" };

describe("saveThenFreeze", () => {
  it("saves each unsaved field with the latest revision, then freezes", async () => {
    const seen: number[] = [];
    const save = async (rev: number) => (seen.push(rev), ok({ version: { editRevision: rev + 1 } }));
    const unsaved: Unsaved = new Map<string, () => { save: typeof save } | null>([
      ["a", () => ({ save })],
      ["b", () => null],
      ["c", () => ({ save })],
    ]);
    const freeze = vi.fn(async () => ok("frozen"));
    expect(await saveThenFreeze(unsaved, 4, freeze)).toEqual(ok("frozen"));
    expect(seen).toEqual([4, 5]);
  });

  it("freezes nothing after a refused save or a typed value that cannot be saved", async () => {
    const freeze = vi.fn(async () => ok());
    expect(await saveThenFreeze(new Map([["a", () => ({ save: async () => refused })]]), 1, freeze)).toEqual(refused);
    expect(await saveThenFreeze(new Map([["a", () => ({ invalid: "VALIDATION" })]]), 1, freeze)).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(freeze).not.toHaveBeenCalled();
  });
});

describe("the estimate's submit button", () => {
  beforeEach(() => (reset(), h.submit.mockClear()));

  it("saves what was typed before submitting", async () => {
    const calls: string[] = [];
    h.submit.mockImplementation(async () => (calls.push("submit"), ok()));
    h.ctx = {
      dto: {
        estimate: { id: "e", kind: "ESTIMATE", client: null, number: "E-1", title: "t" },
        version: {
          id: "v",
          status: "DRAFT",
          editRevision: 3,
          versionNo: 1,
          region: { nameAr: "" },
          priceListAsOf: "2026-01-01",
        },
        versions: [{ id: "v", versionNo: 1 }],
        internal: true,
      },
      unsaved: { current: new Map([["pct", () => ({ save: async () => (calls.push("pct"), ok()) })]]) },
      mutate: (fn: () => Promise<unknown>) => void fn(),
      pending: false,
    };
    const tree = render(HeaderBar, {
      perms: { edit: true, send: false, decide: false, createProject: false, createClient: false } as never,
      project: null,
      defaultPdf: "client-summary",
      onDialog: () => {},
    });
    find(tree, (e) => !!e.props.onClick && textOf(e.props.children) === "actions.submit")[0].props.onClick();
    await settle();
    expect(calls).toEqual(["pct", "submit"]);
  });
});
