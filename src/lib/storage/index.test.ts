import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalDiskDriver, resolveKey } from "./index";

describe("resolveKey", () => {
  const root = path.resolve("/srv/media");

  it("accepts nested keys", () => {
    expect(resolveKey(root, "p1/2026/11/a.webp")).toBe(path.join(root, "p1", "2026", "11", "a.webp"));
  });

  it.each([
    ["parent traversal", "../etc/passwd"],
    ["sibling prefix", "../media-evil/x.jpg"],
    ["absolute key", path.resolve("/etc/passwd")],
    ["root itself", "."],
    ["empty", ""],
    ["nul byte", "a\0b"],
  ])("rejects %s", (_label, key) => {
    expect(() => resolveKey(root, key)).toThrow("Invalid storage key");
  });
});

describe("LocalDiskDriver", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "trust-media-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("round-trips a file and builds the internal nginx path", async () => {
    const s = new LocalDiskDriver(dir);
    await s.put("p1/x.txt", Buffer.from("مرحبا"));
    expect((await s.get("p1/x.txt")).toString()).toBe("مرحبا");
    expect(s.internalUrl("p1/x.txt")).toBe("/protected-media/p1/x.txt");
    await s.remove("p1/x.txt");
    await expect(s.get("p1/x.txt")).rejects.toThrow();
  });
});
