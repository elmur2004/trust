/** What the phone still needs before attendance and location checks work. */
import { describe, expect, it } from "vitest";
import { grantOf, setupIssues } from "../components/setup-state";

const ready = { geo: "granted", cam: "granted", push: "on", needsHomeScreen: false } as const;

describe("setup state", () => {
  it("nothing is missing on a ready phone", () => expect(setupIssues(ready)).toEqual([]));
  it("lists each missing thing once, with refusals marked as blocked", () => {
    expect(setupIssues({ geo: "denied", cam: "prompt", push: "off", needsHomeScreen: false })).toEqual([
      { step: "location", blocked: true },
      { step: "camera", blocked: false },
      { step: "notifications", blocked: false },
    ]);
  });
  it("permission granted without a subscription still needs notifications", () => {
    expect(setupIssues({ ...ready, push: "off" })).toEqual([{ step: "notifications", blocked: false }]);
  });
  it("on an iPhone the home screen comes before notifications", () => {
    expect(setupIssues({ ...ready, push: "unsupported", needsHomeScreen: true })).toEqual([
      { step: "install", blocked: false },
    ]);
  });
  it("an answer given once is remembered only where the browser can't say", () => {
    expect(grantOf("granted", null, false)).toBe("granted");
    expect(grantOf(null, "granted", false)).toBe("granted");
    expect(grantOf(null, null, false)).toBe("prompt");
    expect(grantOf("prompt", "granted", true)).toBe("granted"); // Safari asks again every time
    expect(grantOf("prompt", "granted", false)).toBe("prompt");
    expect(grantOf("denied", "granted", true)).toBe("denied");
  });
});
