import { describe, expect, it } from "vitest";
import { pageSize, zipLinks } from "../links";

describe("zip links and gallery pages", () => {
  it("one plain link up to the limit, numbered parts above it", () => {
    expect(zipLinks("p1", { total: 200, max: 200 })).toEqual([{ href: "/api/media/zip?projectId=p1", part: 1 }]);
    expect(zipLinks("p1", { total: 401, max: 200 }).map((l) => l.href)).toEqual([
      "/api/media/zip?projectId=p1&part=1",
      "/api/media/zip?projectId=p1&part=2",
      "/api/media/zip?projectId=p1&part=3",
    ]);
    expect(zipLinks("p1", { total: 0, max: 200 })).toEqual([]);
  });
  it("a selection is split into links short enough for the server", () => {
    const ids = Array.from({ length: 450 }, (_, k) => `id${k}`);
    const links = zipLinks("p1", { ids, max: 1000 });
    expect(links).toHaveLength(3);
    expect(links.flatMap((l) => l.href.split("ids=")[1]!.split(","))).toEqual(ids);
  });
  it("the page size grows with 'show older' and has no cap", () => {
    expect(pageSize(undefined)).toBe(120);
    expect(pageSize("abc")).toBe(120);
    expect(pageSize("5")).toBe(120);
    expect(pageSize("2400")).toBe(2400);
  });
});
