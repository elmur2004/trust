/** What happened to one write: sent, queued or refused (review ui-field#1), and what the bin takes with it (#4). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem } from "../outbox/db";

const rows = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../outbox/db", () => {
  const all = () => ([...rows.values()] as OutboxItem[]).sort((a, b) => a.createdAt - b.createdAt);
  const byStatus = async (status: string) => all().filter((r) => r.status === status);
  return {
    fieldDb: () => ({
      outbox: {
        put: async (r: OutboxItem) => void rows.set(r.id, { ...r }),
        get: async (id: string) => rows.get(id),
        delete: async (id: string) => void rows.delete(id),
        bulkDelete: async (ids: string[]) => ids.forEach((id) => rows.delete(id)),
        update: async (id: string, patch: Partial<OutboxItem>) =>
          void (rows.has(id) && rows.set(id, { ...(rows.get(id) as OutboxItem), ...patch })),
        toArray: async () => all(),
        where: () => ({ equals: (s: string) => ({ sortBy: () => byStatus(s) }) }),
      },
      kv: { get: async () => undefined, put: async () => undefined },
    }),
  };
});

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const urls = () => fetched.mock.calls.map(([u]) => u);
const ok = async () => Response.json({ ok: true, data: { n: 1 } });
const refuse = async () => Response.json({ ok: false, code: "NO_SESSION", messageAr: "مسجلتش حضور" }, { status: 422 });
const noSignal = async (): Promise<Response> => {
  throw new TypeError("Failed to fetch");
};
const kept = () => [...rows.keys()].sort();
const photo = {
  url: "/media",
  body: { clientMutationId: "p1" },
  label: "صورة",
  file: { blob: new Blob(["x"]), name: "p.jpg" },
};
const write = { url: "/reports", body: { clientMutationId: "w1", photoMutationIds: ["p1"] }, label: "تقرير" };
const failedItem = (id: string, body: Record<string, unknown> = {}): OutboxItem => ({
  id,
  url: "/x",
  method: "POST",
  body,
  label: id,
  createdAt: 1,
  attempts: 1,
  nextAttemptAt: 0,
  status: "failed",
  error: { code: "CONFLICT", messageAr: "قديم" },
});

let send: typeof import("../send");
let outbox: typeof import("../outbox/outbox");

beforeEach(async () => {
  rows.clear();
  fetched.mockReset().mockImplementation(ok);
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.resetModules();
  send = await import("../send");
  outbox = await import("../outbox/outbox");
});
afterEach(() => vi.unstubAllGlobals());

describe("sendWrite says what happened to this write", () => {
  it("sent, with the server's answer", async () => {
    expect(await send.sendWrite([write])).toEqual({ state: "sent", data: { n: 1 } });
    expect(kept()).toEqual([]);
  });

  it("refused with no photo: the message, and nothing left behind", async () => {
    fetched.mockImplementation(refuse);
    expect(await send.sendWrite([write])).toMatchObject({
      state: "refused",
      code: "NO_SESSION",
      message: "مسجلتش حضور",
    });
    expect(kept()).toEqual([]);
  });

  it("refused after its photo was delivered is still refused", async () => {
    fetched.mockImplementationOnce(ok).mockImplementation(refuse);
    expect(await send.sendWrite([photo, write])).toMatchObject({ state: "refused" });
    expect(urls()).toEqual(["/media", "/reports"]);
    expect(kept()).toEqual([]);
  });

  it("a refused photo holds the write that needs it back", async () => {
    fetched.mockImplementation(refuse);
    expect(await send.sendWrite([photo, write])).toMatchObject({ state: "refused" });
    expect(urls()).toEqual(["/media"]);
    expect(kept()).toEqual([]);
  });

  it("offline: saved, both kept in order", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(await send.sendWrite([photo, write])).toEqual({ state: "queued" });
    expect(kept()).toEqual(["p1", "w1"]);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("a server in trouble is not a refusal", async () => {
    for (const status of [500, 502, 429, 401]) {
      rows.clear();
      fetched.mockImplementation(async () => new Response("<html>", { status }));
      expect(await send.sendWrite([write])).toEqual({ state: "queued" });
      expect(kept()).toEqual(["w1"]);
    }
  });

  it("an unrelated failed item in the queue changes nothing", async () => {
    rows.set("old", failedItem("old"));
    expect(await send.sendWrite([write])).toMatchObject({ state: "sent" });
    fetched.mockImplementation(noSignal);
    expect(await send.sendWrite([{ ...write, body: { clientMutationId: "w2" } }])).toEqual({ state: "queued" });
    expect(kept()).toEqual(["old", "w2"]);
  });

  it("offline work sent later: a refused photo keeps the write, and retry sends both", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    await send.sendWrite([photo, write]);
    vi.stubGlobal("navigator", { onLine: true });
    fetched.mockImplementation(refuse);
    await outbox.flush(true);
    expect(urls()).toEqual(["/media"]);
    expect([...rows.values()].map((r) => (r as OutboxItem).status)).toEqual(["failed", "failed"]);
    fetched.mockReset().mockImplementation(ok);
    await outbox.retry("w1");
    await outbox.flush(true);
    expect(urls()).toEqual(["/media", "/reports"]);
    expect(kept()).toEqual([]);
  });
});

describe("the bin", () => {
  it("takes a photo together with the write that needs it, from either end", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    await send.sendWrite([photo, write]);
    rows.set("other", failedItem("other"));
    const items = [...rows.values()] as OutboxItem[];
    expect(
      outbox
        .goesWith(items, "p1")
        .map((i) => i.id)
        .sort(),
    ).toEqual(["p1", "w1"]);
    expect(
      outbox
        .goesWith(items, "w1")
        .map((i) => i.id)
        .sort(),
    ).toEqual(["p1", "w1"]);
    expect(outbox.goesWith(items, "other").map((i) => i.id)).toEqual(["other"]);
    await outbox.discard("p1");
    expect(kept()).toEqual(["other"]);
  });
});
