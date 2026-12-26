import { describe, expect, it } from "vitest";
import { dayEntries, isSuggested, SUGGEST_URL, UPLOAD_URL, type QueuedWrite } from "../day-photos";

const upload = (id: string, status: "pending" | "failed" = "pending", projectId = "p1"): QueuedWrite => ({
  id,
  url: UPLOAD_URL,
  status,
  body: { kind: "PHOTO", projectId },
});
const mark = (body: Record<string, unknown>, status: "pending" | "failed" = "pending"): QueuedWrite => ({
  id: crypto.randomUUID(),
  url: SUGGEST_URL,
  status,
  body,
});

describe("the day's photos on the phone", () => {
  const server = [{ id: "m1", clientMutationId: "u1", visibility: "INTERNAL" as const }];

  it("shows each photo once: taken now, still queued, or already on the server", () => {
    const e = dayEntries("p1", server, ["u3", "u1"], [upload("u2"), upload("u3"), upload("u9", "pending", "p2")]);
    expect(e.map((x) => x.key)).toEqual(["u3", "u2", "u1"]);
    expect(e.find((x) => x.key === "u2")).toMatchObject({ waiting: true, refused: false, server: undefined });
    expect(e.find((x) => x.key === "u1")!.server?.id).toBe("m1");
  });

  it("a mark is read from the phone first, unless the server refused it", () => {
    const [onServer] = dayEntries("p1", server, [], []);
    const [queued] = dayEntries("p1", [], [], [upload("u2")]);
    expect(isSuggested(onServer!, [], {})).toBe(false);
    expect(isSuggested(onServer!, [mark({ mediaId: "m1", suggested: true })], {})).toBe(true);
    expect(isSuggested(queued!, [mark({ photoMutationId: "u2", suggested: true })], {})).toBe(true);
    expect(isSuggested(onServer!, [], { u1: true })).toBe(true);
    expect(isSuggested(onServer!, [mark({ mediaId: "m1", suggested: true }, "failed")], { u1: true })).toBe(false);
  });
});
