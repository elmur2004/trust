/** Editing a visit or a client never drops who (or what) is on it because they left the "active" list. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { find, render, reset, textOf } from "@/modules/catalog/__tests__/hook-harness";
import { ClientSheet } from "../components/client-form";
import { ScheduleForm } from "../components/visit-parts";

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
vi.mock("../actions", () => ({}));
vi.mock("@/modules/media/actions", () => ({}));
vi.mock("@/lib/actions/use-action", () => ({
  useErrorText: () => () => "",
  useActionRunner: () => ({ run: vi.fn(), pending: false, error: null }),
}));

const staff = [{ id: "u1", name: "منى" }];
const select = (tree: unknown, id: string) => {
  const s = find(tree, (e) => e.props.id === id && "defaultValue" in e.props)[0];
  const options = find(s, (e) => e.type === "option");
  return {
    value: s.props.defaultValue,
    values: options.map((o) => o.props.value),
    text: options.map((o) => textOf(o.props.children)),
  };
};

describe("the current choice stays an option", () => {
  beforeEach(reset);

  it("a visit keeps a visitor who is no longer in the staff list", () => {
    const visit = {
      id: "v1",
      scheduledAt: "2026-05-01T09:00:00.000Z",
      isPaid: false,
      address: null,
      lat: null,
      lng: null,
      notes: null,
      engineerId: "gone",
      engineerName: "سامح",
      photos: [],
      status: "SCHEDULED",
    };
    const s = select(render(ScheduleForm, { clientId: "c", visit, staff, onDone: () => {} }), "v-eng");
    expect(s.value).toBe("gone");
    expect(s.values).toEqual(["", "gone", "u1"]);
    expect(s.text[1]).toContain("سامح");
    expect(s.text[1]).toContain("notListed");
  });

  it("a client keeps an owner and a region that are no longer offered", () => {
    const tree = render(ClientSheet, {
      initial: {
        id: "c",
        name: "عميل",
        phone: "010",
        ownerUserId: "gone",
        ownerName: "سامح",
        regionId: "old",
        regionName: "المقطم",
      },
      regions: [{ id: "r1", nameAr: "القاهرة" }],
      staff,
      onDone: () => {},
    });
    expect(select(tree, "c-owner").values).toEqual(["", "gone", "u1"]);
    expect(select(tree, "c-region").values).toEqual(["", "old", "r1"]);
  });

  it("adds nothing when the current one is in the list", () => {
    const tree = render(ClientSheet, {
      initial: { id: "c", name: "عميل", phone: "010", ownerUserId: "u1", ownerName: "منى" },
      regions: [],
      staff,
      onDone: () => {},
    });
    expect(select(tree, "c-owner").values).toEqual(["", "u1"]);
  });
});
