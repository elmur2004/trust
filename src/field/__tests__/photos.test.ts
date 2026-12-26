import { describe, expect, it, vi } from "vitest";

const enqueue = vi.fn();
vi.mock("../outbox/outbox", () => ({ enqueue: (i: unknown) => enqueue(i) }));

describe("queuePhoto", () => {
  it("sends the time and place of the shutter, not of the submit", async () => {
    const { queuePhoto } = await import("../photos");
    const blob = new Blob(["x"]);
    await queuePhoto("p1", { blob, url: "", takenAt: "2026-05-01T08:00:00.000Z", lat: 30.1, lng: 31.2 }, "l");
    expect(enqueue.mock.calls[0]![0].body).toMatchObject({
      takenAt: "2026-05-01T08:00:00.000Z",
      lat: 30.1,
      lng: 31.2,
      projectId: "p1",
      kind: "PHOTO",
    });
  });
});
