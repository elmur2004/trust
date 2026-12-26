import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem } from "../db";

/** A field write with its photo and signature: sent in order at once, or queued in the same order. */
const rows = vi.hoisted(() => new Map<string, unknown>());
const pending = () => ([...rows.values()] as OutboxItem[]).filter((r) => r.status === "pending");
vi.mock("../db", () => ({
  fieldDb: () => ({
    outbox: {
      put: async (r: OutboxItem) => void rows.set(r.id, { ...r }),
      get: async (id: string) => rows.get(id),
      delete: async (id: string) => void rows.delete(id),
      bulkDelete: async (ids: string[]) => ids.forEach((id) => rows.delete(id)),
      update: async (id: string, patch: Partial<OutboxItem>) =>
        void rows.set(id, { ...(rows.get(id) as OutboxItem), ...patch }),
      where: () => ({
        equals: (status: string) => ({
          sortBy: async () => ([...rows.values()] as OutboxItem[]).filter((r) => r.status === status),
        }),
      }),
    },
    kv: { get: async () => undefined },
  }),
}));

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const urls = () => fetched.mock.calls.map(([u]) => u);
const ok = () => Promise.resolve(Response.json({ ok: true, data: { status: "POSTED" } }));
const noSignal = () => Promise.reject(new TypeError("Failed to fetch"));
const steps = () => [
  { url: "/media", body: { clientMutationId: "p" }, label: "photo", file: { blob: new Blob(["x"]), name: "p.jpg" } },
  { url: "/movements", body: { clientMutationId: "m", photoMutationId: "p" }, label: "movement" },
];

let sendOrQueue: typeof import("../../send").sendOrQueue;

beforeEach(async () => {
  rows.clear();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.resetModules();
  ({ sendOrQueue } = await import("../../send"));
});
afterEach(() => vi.unstubAllGlobals());

describe("sendOrQueue", () => {
  it("sends the photo and then the movement, and answers with the movement's result", async () => {
    fetched.mockImplementation(ok);
    const sent = await sendOrQueue(steps());
    expect(urls()).toEqual(["/media", "/movements"]);
    expect(fetched.mock.calls[0]![1].body).toBeInstanceOf(FormData);
    expect(sent).toMatchObject({ queued: false, result: { ok: true } });
    expect(rows.size).toBe(0);
  });

  it("without signal keeps both, in order, with their ids and capture time", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(await sendOrQueue(steps())).toEqual({ queued: true });
    expect(pending().map((r) => r.id)).toEqual(["p", "m"]);
    expect(pending()[1]!.body.capturedAt).toBeTruthy();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("queues what is left when the signal drops in the middle", async () => {
    fetched.mockImplementationOnce(ok).mockImplementation(noSignal);
    expect(await sendOrQueue(steps())).toEqual({ queued: true });
    expect(pending().map((r) => r.id)).toEqual(["m"]);
  });

  it("a refused photo stops there and nothing is queued", async () => {
    fetched.mockResolvedValue(Response.json({ ok: false, code: "FILE_TOO_LARGE", messageAr: "" }, { status: 422 }));
    const sent = await sendOrQueue(steps());
    expect(sent).toMatchObject({ queued: false, result: { ok: false, code: "FILE_TOO_LARGE" } });
    expect(urls()).toEqual(["/media"]);
    expect(rows.size).toBe(0);
  });

  it("never overtakes work that is still waiting", async () => {
    rows.set("old", { id: "old", url: "/old", method: "POST", body: {}, status: "pending", createdAt: 1, attempts: 0 });
    fetched.mockImplementation(noSignal);
    expect(await sendOrQueue(steps())).toEqual({ queued: true });
    expect(pending().map((r) => r.id)).toEqual(["old", "p", "m"]);
  });
});
