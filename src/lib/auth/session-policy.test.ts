import { describe, expect, it } from "vitest";
import { ROLES } from "./permissions";
import {
  isExpiredByPolicy,
  sessionPolicyFor,
  SLIDING_SESSION_SEC,
  STAFF_SESSION_SEC,
} from "./session-policy";

const h = (n: number) => n * 3600 * 1000;

describe("session policy", () => {
  it("field roles and clients get 30-day sliding sessions", () => {
    for (const role of ["SITE_ENGINEER", "STOREKEEPER", "CLIENT"] as const) {
      expect(sessionPolicyFor(role)).toEqual({
        maxAgeSec: SLIDING_SESSION_SEC,
        sliding: true,
      });
    }
  });

  it("office staff get 12 h absolute sessions", () => {
    for (const role of [
      "OWNER",
      "MANAGER",
      "ACCOUNTANT",
      "DESIGNER",
    ] as const) {
      expect(sessionPolicyFor(role)).toEqual({
        maxAgeSec: STAFF_SESSION_SEC,
        sliding: false,
      });
    }
  });

  it("expires a staff session after 12 h regardless of activity", () => {
    const now = new Date("2026-11-28T20:00:00Z");
    expect(
      isExpiredByPolicy("MANAGER", new Date(now.getTime() - h(11.9)), now),
    ).toBe(false);
    expect(
      isExpiredByPolicy("MANAGER", new Date(now.getTime() - h(12.1)), now),
    ).toBe(true);
  });

  it("never expires sliding sessions by policy", () => {
    const now = new Date();
    expect(
      isExpiredByPolicy(
        "SITE_ENGINEER",
        new Date(now.getTime() - h(24 * 29)),
        now,
      ),
    ).toBe(false);
  });

  it("covers every role", () => {
    for (const role of ROLES)
      expect(sessionPolicyFor(role).maxAgeSec).toBeGreaterThan(0);
  });
});
