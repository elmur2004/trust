/** A queued write belongs to who made it: another person signing in on the phone never sends it. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem } from "../db";

const rows = vi.hoisted(() => new Map<string, unknown>());
const kv = vi.hoisted(() => new Map<string, string>());
const cleared = vi.hoisted(() => ({ n: 0 }));
vi.mock("../db", () => ({
  fieldDb: () => ({
    outbox: {
      put: async (r: OutboxItem) => void rows.set(r.id, { ...r }),
      delete: async (id: string) => void rows.delete(id),
      update: async (id: string, patch: Partial<OutboxItem>) =>
        void rows.set(id, { ...(rows.get(id) as OutboxItem), ...patch }),
      toArray: async () => [...rows.values()],
      where: () => ({
        equals: (status: string) => ({
          sortBy: async () =>
            ([...rows.values()] as OutboxItem[])
              .filter((r) => r.status === status)
              .sort((a, b) => a.createdAt - b.createdAt),
        }),
      }),
    },
    kv: {
      get: async (key: string) => (kv.has(key) ? { key, value: kv.get(key)! } : undefined),
      put: async (r: { key: string; value: string }) => void kv.set(r.key, r.value),
    },
    cache: { clear: async () => void cleared.n++ },
  }),
}));

const send = vi.fn<(url: string) => Promise<Response>>();
const sent = () => send.mock.calls.map(([u]) => u);
let outbox: typeof import("../outbox");

const open = async () => {
  vi.resetModules(); // a fresh page load: only what the phone stored is remembered
  outbox = await import("../outbox");
};

beforeEach(async () => {
  rows.clear();
  kv.clear();
  cleared.n = 0;
  send.mockReset().mockImplementation(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", send);
  vi.stubGlobal("navigator", { onLine: false });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  await open();
});

describe("the offline queue belongs to its user", () => {
  it("keeps one person's work for them while another is signed in", async () => {
    await outbox.setOutboxUser("engineer-a");
    await outbox.enqueue({ url: "/spend", body: {}, label: "مصروف" });
    expect(await outbox.unsentCount()).toBe(1);

    await open();
    await outbox.setOutboxUser("engineer-b");
    expect(cleared.n).toBe(1); // the reads cached for the first person are not shown to the second
    await outbox.enqueue({ url: "/morning", body: {}, label: "صباحية" });
    vi.stubGlobal("navigator", { onLine: true });
    await outbox.flush(true);
    expect(sent()).toEqual(["/morning"]);
    expect(await outbox.unsentCount()).toBe(0);
    expect(await outbox.othersCount()).toBe(1);

    await open();
    await outbox.setOutboxUser("engineer-a");
    await outbox.flush(true);
    expect(sent()).toEqual(["/morning", "/spend"]);
    expect(rows.size).toBe(0);
  });

  it("an item queued before the app knew its users is sent by whoever is signed in", async () => {
    await outbox.enqueue({ url: "/old", body: {}, label: "قديم" });
    await outbox.setOutboxUser("engineer-b");
    vi.stubGlobal("navigator", { onLine: true });
    await outbox.flush(true);
    expect(sent()).toEqual(["/old"]);
  });
});
