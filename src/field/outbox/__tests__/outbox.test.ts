import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem } from "../db";

/** An in-memory stand-in for the Dexie table: only the calls the outbox makes. */
const rows = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../db", () => ({
  fieldDb: () => ({
    outbox: {
      put: async (r: OutboxItem) => void rows.set(r.id, { ...r }),
      get: async (id: string) => rows.get(id),
      delete: async (id: string) => void rows.delete(id),
      update: async (id: string, patch: Partial<OutboxItem>) =>
        void (rows.has(id) && rows.set(id, { ...(rows.get(id) as OutboxItem), ...patch })),
      where: () => ({
        equals: (status: string) => ({
          sortBy: async () =>
            ([...rows.values()] as OutboxItem[])
              .filter((r) => r.status === status)
              .sort((a, b) => a.createdAt - b.createdAt),
        }),
      }),
    },
  }),
}));

type Outbox = typeof import("../outbox");
const on = new Map<string, () => void>();
const fire = (event: string) => on.get(event)!();
const listen = { addEventListener: (e: string, f: () => void) => on.set(e, f), removeEventListener: () => undefined };
const reply = (status: number) => new Response(status === 204 ? null : "{}", { status });
const noSignal = () => Promise.reject(new TypeError("Failed to fetch"));

const send = vi.fn<(url: string) => Promise<Response>>();
const sentUrls = () => send.mock.calls.map(([url]) => url);
let outbox: Outbox;
let stop: () => void;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-20T08:00:00Z") });
  rows.clear();
  on.clear();
  send.mockReset();
  vi.stubGlobal("fetch", send);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("document", { ...listen, visibilityState: "visible" });
  vi.stubGlobal("window", { ...listen, setInterval, clearInterval, setTimeout, clearTimeout });
  vi.resetModules();
  outbox = await import("../outbox");
  stop = outbox.startSync();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const queue = async (...urls: string[]) => {
  for (const url of urls) {
    await outbox.enqueue({ url, body: {}, label: url });
    await vi.advanceTimersByTimeAsync(1);
  }
};

describe("the signal comes back", () => {
  it("sends everything at once, in order and once each, however long the phone was without signal", async () => {
    send.mockImplementation(noSignal);
    await queue("/a", "/b", "/c");
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    send.mockReset().mockImplementation(async () => reply(200));
    fire("online");
    await vi.advanceTimersByTimeAsync(0);
    expect(sentUrls()).toEqual(["/a", "/b", "/c"]);
    expect(rows.size).toBe(0);
  });

  it("does not wait when the last request of the dead period is still failing as the signal returns", async () => {
    let fail!: (e: Error) => void;
    send.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    await queue("/a");
    send.mockImplementation(async () => reply(200));
    fire("online");
    fail(new TypeError("network changed"));
    await vi.advanceTimersByTimeAsync(0);
    expect(rows.size).toBe(0);
  });

  it("tries again within seconds when the first attempt is too early", async () => {
    send.mockImplementation(noSignal);
    await queue("/a");
    await vi.advanceTimersByTimeAsync(3600_000);
    fire("online"); // the phone has a signal, the connection is not up yet
    await vi.advanceTimersByTimeAsync(0);
    send.mockImplementation(async () => reply(200));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(rows.size).toBe(0);
  });

  it("notices within half a minute when the browser never reported the loss (weak signal)", async () => {
    send.mockImplementation(noSignal);
    await queue("/a");
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    send.mockImplementation(async () => reply(200));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(rows.size).toBe(0);
  });

  it("sends when the app is opened again, also an item an older version had put off for minutes", async () => {
    send.mockImplementation(noSignal);
    await queue("/a");
    const [id, row] = [...rows.entries()][0] as [string, OutboxItem];
    rows.set(id, { ...row, attempts: 9, nextAttemptAt: Date.now() + 300_000 });
    send.mockImplementation(async () => reply(200));
    fire("visibilitychange");
    await vi.advanceTimersByTimeAsync(0);
    expect(rows.size).toBe(0);
  });
});

describe("the phone knows it is offline", () => {
  it("queues without trying, stays responsive, and sends when the signal returns", async () => {
    const phone = { onLine: false };
    vi.stubGlobal("navigator", phone);
    await queue("/a", "/b", "/c"); // each one asks for a pass; none may wait for another for ever
    await vi.advanceTimersByTimeAsync(3600_000);
    expect(send).not.toHaveBeenCalled();
    send.mockImplementation(async () => reply(200));
    phone.onLine = true;
    fire("online");
    await vi.advanceTimersByTimeAsync(0);
    expect(sentUrls()).toEqual(["/a", "/b", "/c"]);
  });
});

describe("the server answers", () => {
  it("a server in trouble is still left alone for longer and longer", async () => {
    send.mockImplementation(async () => reply(503));
    await queue("/a", "/b");
    await vi.advanceTimersByTimeAsync(3600_000);
    expect(new Set(sentUrls())).toEqual(new Set(["/a"])); // later items wait for the first
    expect(send.mock.calls.length).toBeLessThan(20); // an attempt every 30 s would be 120
  });

  it("one hiccup after hours without signal costs seconds, not minutes", async () => {
    send.mockImplementation(noSignal);
    await queue("/a");
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    send.mockImplementationOnce(async () => reply(502)).mockImplementation(async () => reply(200));
    fire("online");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(rows.size).toBe(0);
  });

  it("a refused item is kept with its error and never sent again by itself", async () => {
    send.mockImplementation(async (url) => reply(url === "/a" ? 422 : 200));
    await queue("/a", "/b");
    fire("online");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(sentUrls()).toEqual(["/a", "/b"]);
    expect([...rows.values()]).toMatchObject([{ url: "/a", status: "failed" }]);
  });
});
