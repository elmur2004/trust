import { describe, expect, it } from "vitest";
import { addMonths, monthWeeks, parseDateEntry } from "./date-entry";

describe("parseDateEntry", () => {
  it.each([
    ["20/12/2026", "2026-12-20"],
    ["1/2/2026", "2026-02-01"], // day first, never month first
    ["12/11/2026", "2026-11-12"],
    ["20-12-2026", "2026-12-20"],
    ["20.12.2026", "2026-12-20"],
    ["20 12 2026", "2026-12-20"],
    ["20122026", "2026-12-20"],
    ["٢٠/١٢/٢٠٢٦", "2026-12-20"],
    [" 2026-12-20 ", "2026-12-20"],
    ["29/02/2028", "2028-02-29"],
  ])("%s → %s", (text, iso) => expect(parseDateEntry(text)).toBe(iso));

  it.each(["", "20", "20/12", "20/12/202", "31/02/2026", "29/02/2026", "20/13/2026", "0/1/2026", "12/31/2026", "بكرة"])(
    "%s is not a date",
    (text) => expect(parseDateEntry(text, true)).toBeNull(),
  );

  it("a two-digit year only counts once the field is left", () => {
    expect(parseDateEntry("20/12/26")).toBeNull(); // may still become 20/12/2600 while typing
    expect(parseDateEntry("20/12/26", true)).toBe("2026-12-20");
    expect(parseDateEntry("20/12/69", true)).toBe("2069-12-20");
    expect(parseDateEntry("20/12/70", true)).toBe("1970-12-20");
    expect(parseDateEntry("20/12/0026", true)).toBeNull();
  });
});

describe("calendar", () => {
  it("weeks start on Saturday and cover the month once", () => {
    const weeks = monthWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(weeks[0]).toEqual([null, null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(monthWeeks("2028-02").flat().filter(Boolean)).toHaveLength(29);
    expect(monthWeeks("2026-08")[0]![0]).toBe("2026-08-01"); // a month that starts on Saturday has no empty first week
  });

  it("a month away keeps the day, or the last one there is", () => {
    expect(addMonths("2026-12-20", 1)).toBe("2027-01-20");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-12-20", -12)).toBe("2025-12-20");
  });
});
