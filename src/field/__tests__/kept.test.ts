/** The copy kept for offline: what drops it, what keeps it (review ui-field#2), and a shared phone (#6). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => new Map<string, { key: string; value: unknown; savedAt: number }>());
const kv = vi.hoisted(() => new Map<string, string>());
const outboxRows = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../outbox/db", () => ({
  fieldDb: () => ({
    cache: {
      get: async (key: string) => rows.get(key),
      put: async (r: { key: string; value: unknown; savedAt: number }) => void rows.set(r.key, r),
      delete: async (key: string) => void rows.delete(key),
      clear: async () => rows.clear(),
    },
    kv: {
      get: async (key: string) => (kv.has(key) ? { key, value: kv.get(key)! } : undefined),
      put: async (r: { key: string; value: string }) => void kv.set(r.key, r.value),
    },
    outbox: { toArray: async () => [...outboxRows.values()] },
  }),
}));

import { readKept, type CachedRead } from "../cache";
import { forgetPages, keepPages } from "../pages";

const fetched = vi.fn<(url: string) => Promise<Response>>();
const pages = new Map<string, Map<string, Response>>();
const cachesFake = {
  delete: async (name: string) => pages.delete(name),
  open: async (name: string) => {
    const c = pages.get(name) ?? pages.set(name, new Map()).get(name)!;
    return { put: async (url: string, res: Response) => void c.set(url, res) };
  },
};

beforeEach(() => {
  rows.clear();
  kv.clear();
  pages.clear();
  outboxRows.clear();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("caches", cachesFake);
  vi.stubGlobal("navigator", { onLine: true, serviceWorker: { controller: {} } });
});
afterEach(() => vi.unstubAllGlobals());

const read = async () => {
  const shown: CachedRead<{ n: number }>[] = [];
  await readKept<{ n: number }>("k", "/api/x", (s) => shown.push(s));
  return shown.at(-1)!;
};
const keep = () => rows.set("k", { key: "k", value: { n: 1 }, savedAt: 1000 });

describe("the kept copy", () => {
  it("is replaced by a good answer", async () => {
    keep();
    fetched.mockResolvedValue(Response.json({ ok: true, data: { n: 2 } }));
    expect(await read()).toEqual({ data: { n: 2 }, savedAt: null, kept: false, error: null });
    expect(rows.get("k")!.value).toEqual({ n: 2 });
  });

  it("is dropped only when the server says the person may no longer see it", async () => {
    for (const [status, code] of [
      [403, "FORBIDDEN"],
      [404, "NOT_FOUND"],
    ] as const) {
      keep();
      fetched.mockResolvedValue(Response.json({ ok: false, code, messageAr: "" }, { status }));
      expect(await read()).toMatchObject({ data: null, savedAt: null, error: { code } });
      expect(rows.has("k")).toBe(false);
    }
  });

  it("stays, with its time and the error, through any other failure", async () => {
    const failures = [
      () => Response.json({ ok: false, code: "INTERNAL", messageAr: "" }, { status: 500 }),
      () => new Response("<html>", { status: 502 }),
      () => new Response("<html>", { status: 429 }),
      () => Response.json({ ok: false, code: "UNAUTHORIZED", messageAr: "" }, { status: 401 }),
      () => new Response("<html>login to the hotspot</html>", { status: 200 }),
      () => new Response("<html>", { status: 403 }), // a hotspot's page, not this server's decision
    ];
    for (const failure of failures) {
      keep();
      fetched.mockResolvedValue(failure());
      const s = await read();
      expect(s).toMatchObject({ data: { n: 1 }, savedAt: 1000 });
      expect(s.error).toBeTruthy();
      expect(rows.has("k")).toBe(true);
    }
  });

  it("without signal shows the copy, or the error when there is none", async () => {
    fetched.mockRejectedValue(new TypeError("offline"));
    expect(await read()).toMatchObject({ data: null, error: { code: "OFFLINE" } });
    keep();
    expect(await read()).toEqual({ data: { n: 1 }, savedAt: 1000, kept: true, error: null });
  });
});

describe("a shared phone", () => {
  it("forgetting clears the cached pages and reads, and keeps the queued writes", async () => {
    keep();
    outboxRows.set("w", { id: "w" });
    pages.set("field-pages", new Map([["/field", new Response("A")]]));
    pages.set("static", new Map());
    await forgetPages();
    expect(rows.size).toBe(0);
    expect([...pages.keys()]).toEqual(["static"]);
    expect(outboxRows.size).toBe(1);
  });

  it("a different user appearing forgets the previous one's", async () => {
    vi.resetModules();
    const { setOutboxUser } = await import("../outbox/outbox");
    await setOutboxUser("a");
    keep();
    pages.set("field-pages", new Map());
    await setOutboxUser("a");
    expect(pages.has("field-pages")).toBe(true);
    await setOutboxUser("b");
    expect(pages.has("field-pages")).toBe(false);
    expect(rows.size).toBe(0);
  });
});

describe("pages kept for opening without signal", () => {
  it("keeps the page and fetches its scripts; never a redirect", async () => {
    fetched.mockImplementation(async (url) => {
      if (url === "/field/morning")
        return new Response('<script src="/_next/static/chunks/a.js"></script>', { status: 200 });
      if (url === "/field/custody") return Object.defineProperty(new Response("x"), "redirected", { value: true });
      return new Response("", { status: 200 });
    });
    await keepPages(["/field/morning", "/field/custody"]);
    expect([...pages.get("field-pages")!.keys()]).toEqual(["/field/morning"]);
    expect(fetched).toHaveBeenCalledWith("/_next/static/chunks/a.js");
  });
});
