import { describe, expect, it } from "vitest";
import { groupOf, isMandatory, NOTIFICATION_GROUPS, safeNotificationUrl } from "@/modules/notifications/events";
import { arabicPattern } from "@/modules/search/repo";
import { lastMonths } from "../repo";

describe("dashboards: lastMonths", () => {
  it("returns n Cairo months oldest first, crossing the year", () => {
    expect(lastMonths(3, "2026-02-14")).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(lastMonths(12, "2026-11-29")).toHaveLength(12);
    expect(lastMonths(12, "2026-11-29").at(0)).toBe("2025-12");
    expect(lastMonths(1, "2026-01-01")).toEqual(["2026-01"]);
  });
});

describe("notifications: groups and urls", () => {
  it("maps every type to one group by its prefix; unknown types are 'other'", () => {
    expect(groupOf("approval.requested")).toBe("approvals");
    expect(groupOf("ping.due")).toBe("attendance");
    expect(groupOf("morning.reminder")).toBe("attendance");
    expect(groupOf("payment.recorded")).toBe("finance");
    expect(groupOf("portal.locked")).toBe("finance");
    expect(groupOf("overtime.decided")).toBe("payroll");
    expect(groupOf("chat.message")).toBe("chat");
    expect(groupOf("something.new")).toBe("other");
    expect(groupOf("")).toBe("other");
    for (const t of ["approval.x", "ping.x", "task.x", "custody.x", "payroll.x"])
      expect(NOTIFICATION_GROUPS).toContain(groupOf(t));
  });

  it("approvals and attendance are mandatory, the rest optional", () => {
    expect(NOTIFICATION_GROUPS.filter(isMandatory)).toEqual(["approvals", "attendance"]);
  });

  it("opens only relative paths of this app", () => {
    expect(safeNotificationUrl("/approvals")).toBe("/approvals");
    expect(safeNotificationUrl("//evil.example/x")).toBeNull();
    expect(safeNotificationUrl("https://evil.example")).toBeNull();
    expect(safeNotificationUrl("javascript:alert(1)")).toBeNull();
    // browsers read "\" as "/" and drop tabs/newlines: none of these may leave the app
    expect(safeNotificationUrl("/\\evil.example")).toBeNull();
    expect(safeNotificationUrl("/\t/evil.example")).toBeNull();
    expect(safeNotificationUrl("/.//evil.example")).toBeNull();
    expect(safeNotificationUrl("/payroll/abc?tab=disputes")).toBe("/payroll/abc?tab=disputes");
    expect(safeNotificationUrl("/field/ping/p1")).toBe("/field/ping/p1");
    expect(safeNotificationUrl(null)).toBeNull();
    expect(safeNotificationUrl(undefined)).toBeNull();
  });
});

describe("search: arabicPattern", () => {
  const matches = (q: string, text: string) => new RegExp(arabicPattern(q), "i").test(text);

  it("treats the spellings people mix up as one letter", () => {
    expect(matches("اسامه", "أسامة عبد الله")).toBe(true);
    expect(matches("أسامة", "اسامه")).toBe(true);
    expect(matches("مستشفي", "مستشفى الشروق")).toBe(true);
    expect(matches("مؤسسة", "موسسه")).toBe(true);
    expect(matches("فيلا", "شقة المعادي")).toBe(false);
  });

  it("escapes regex metacharacters and folds Arabic-Indic digits", () => {
    expect(matches(".*", "anything")).toBe(false);
    expect(matches("a+b", "a+b")).toBe(true);
    expect(matches("(x", "(x")).toBe(true);
    expect(matches("٢٠٢٦", "PRJ-2026-0001")).toBe(true);
  });
});
