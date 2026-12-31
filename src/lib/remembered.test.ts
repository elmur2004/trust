import { describe, expect, it, vi } from "vitest";
import { remembered } from "./remembered";

describe("a reading of a text", () => {
  it("is worked out once for each text, and for each thing it stands under", () => {
    const read = vi.fn((text: string, under: string) => [under, text]);
    // a mock has no parameters of its own
    const of = remembered((text: string, under: string) => read(text, under));
    expect(of("وزرة", "بلاط")).toEqual(["بلاط", "وزرة"]);
    expect(of("وزرة", "بلاط")).toBe(of("وزرة", "بلاط"));
    expect(of("وزرة", "باركيه")).toEqual(["باركيه", "وزرة"]);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("keeps an empty answer too, and never more than so many", () => {
    const read = vi.fn((text: string) => (text === "a" ? "" : text));
    const of = remembered((text: string) => read(text), 2);
    for (const x of ["a", "a", "b", "a", "c", "a"]) of(x);
    expect(read.mock.calls.map(([x]) => x)).toEqual(["a", "b", "c", "a"]);
  });
  it("is of the text alone when it reads a list", () => {
    const read = vi.fn((text: string) => text.length);
    const of = remembered((text: string) => read(text));
    expect(["ab", "ab", "abc"].map(of)).toEqual([2, 2, 3]);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
