import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ROLES, type Role } from "./permissions";
import { canOpenPath, decideRoute, homeFor, loginUrl, safeNext, shellOf } from "./routing";

describe("shellOf", () => {
  it.each([
    ["/home", "staff"],
    ["/home/sales", "staff"],
    ["/dashboard", "staff"],
    ["/settings/users", "staff"],
    ["/inventory", "staff"],
    ["/field", "field"],
    ["/field/store", "field"],
    ["/portal", "portal"],
    ["/portal/p1/gallery", "portal"],
    ["/login", "auth"],
    ["/change-password", "auth"],
    ["/api/v1/field/x", "api"],
    ["/", "public"],
    ["/fieldwork", "public"],
    ["/dashboards", "public"],
  ])("%s → %s", (p, k) => expect(shellOf(p)).toBe(k));
});

describe("homeFor / canOpenPath", () => {
  it("every role can open its own home", () => {
    for (const role of ROLES) expect(canOpenPath(role, homeFor(role))).toBe(true);
  });

  const table: [Role, string, boolean][] = [
    ["OWNER", "/dashboard", true],
    ["OWNER", "/field", false],
    ["ACCOUNTANT", "/portal", false],
    ["SITE_ENGINEER", "/dashboard", false],
    ["SITE_ENGINEER", "/field/store", true],
    ["STOREKEEPER", "/inventory", true],
    ["STOREKEEPER", "/inventory/transfers", true],
    ["STOREKEEPER", "/notifications", true],
    ["STOREKEEPER", "/dashboard", false],
    ["STOREKEEPER", "/field", true],
    ["DESIGNER", "/field/more", true],
    ["DESIGNER", "/dashboard", false],
    ["CLIENT", "/portal", true],
    ["CLIENT", "/field", false],
    ["CLIENT", "/dashboard", false],
  ];
  it.each(table)("%s %s → %s", (role, path, ok) => expect(canOpenPath(role, path)).toBe(ok));
});

describe("safeNext", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/projects/p1?tab=store", "/projects/p1?tab=store"],
    ["//evil.com", null],
    ["https://evil.com", null],
    ["/\\evil.com", null],
    ["dashboard", null],
    ["/a\nb", null],
    [null, null],
    // dot segments normalise to a protocol-relative URL (authz review B-1)
    ["/.//evil.com", null],
    ["/..//evil.com", null],
    ["/a/..//evil.com", null],
    ["/%2e//evil.com", null],
    ["/%2e%2e//evil.com", null],
    ["/api/auth/sign-out", null],
  ])("%s → %s", (input, out) => expect(safeNext(input)).toBe(out));

  it("never produces an off-site target (property)", () => {
    const unit = fc.constantFrom("/", ".", "\\", "%", "2", "e", "a", "@", ":", "?", "#", "h");
    fc.assert(
      fc.property(fc.string({ unit }), (s) => {
        const out = safeNext("/" + s);
        if (out !== null) expect(new URL(out, "https://app.example").origin).toBe("https://app.example");
      }),
      { numRuns: 3000 },
    );
  });

  it("loginUrl encodes next", () => {
    expect(loginUrl("/dashboard")).toBe("/login?next=%2Fdashboard");
    expect(loginUrl("/")).toBe("/login");
  });
});

describe("decideRoute", () => {
  it("sends anonymous users of a shell to login with next", () => {
    expect(
      decideRoute({
        pathname: "/dashboard",
        search: "?x=1",
        hasSession: false,
      }),
    ).toEqual({
      kind: "redirect",
      to: "/login?next=%2Fdashboard%3Fx%3D1",
    });
  });

  it("never redirects auth pages or the API (avoids loops on stale cookies)", () => {
    expect(decideRoute({ pathname: "/login", hasSession: true, role: "OWNER" })).toEqual({ kind: "next" });
    expect(decideRoute({ pathname: "/api/v1/field/x", hasSession: false })).toEqual({ kind: "next" });
  });

  it("lets the proxy through when the role is unknown", () => {
    expect(decideRoute({ pathname: "/dashboard", hasSession: true })).toEqual({
      kind: "next",
    });
  });

  it("forces a password change first", () => {
    expect(
      decideRoute({
        pathname: "/field",
        hasSession: true,
        role: "SITE_ENGINEER",
        mustChangePassword: true,
      }),
    ).toEqual({
      kind: "redirect",
      to: "/change-password",
    });
  });

  it("sends a role to its home when it opens another shell", () => {
    expect(decideRoute({ pathname: "/dashboard", hasSession: true, role: "CLIENT" })).toEqual({
      kind: "redirect",
      to: "/portal",
    });
    expect(
      decideRoute({
        pathname: "/portal",
        hasSession: true,
        role: "SITE_ENGINEER",
      }),
    ).toEqual({ kind: "redirect", to: "/field" });
    expect(decideRoute({ pathname: "/field", hasSession: true, role: "MANAGER" })).toEqual({
      kind: "redirect",
      to: "/home",
    });
  });
});
