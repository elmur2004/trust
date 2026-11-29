import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  LIST,
  MATRIX,
  PROJECT_BOUND,
  ROLES,
  assertCan,
  assertCanInProject,
  can,
  canManageAccount,
  isScoped,
  roleAllows,
  scopedProjectWhere,
  scopedStoreWhere,
  settingActionFor,
  type Action,
  type Ctx,
  type Role,
} from "./permissions";
import { EXPECTED, expectedRoles } from "./permissions.expected";

const ctxOf = (role: Role, extra: Partial<Ctx> = {}): Ctx => ({ userId: `u-${role}`, role, ...extra });

describe("permission matrix (table-driven against docs/modules/01-auth-roles.md)", () => {
  it("the expected table covers exactly the actions in MATRIX", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(MATRIX).sort());
  });

  for (const action of ACTIONS) {
    for (const role of ROLES) {
      it(`${role} × ${action}`, () => {
        expect(roleAllows(role, action)).toBe(expectedRoles(action).includes(role));
      });
    }
  }

  it("every action lists at least one role", () => {
    for (const roles of Object.values(MATRIX)) expect(roles.length).toBeGreaterThan(0);
  });
});

describe("scope", () => {
  const eng = ctxOf("SITE_ENGINEER", { projectIds: ["p1"] });

  it("only SITE_ENGINEER and CLIENT are scoped (STOREKEEPER oversees all sites)", () => {
    expect(ROLES.filter(isScoped)).toEqual(["SITE_ENGINEER", "CLIENT"]);
  });

  it("scoped roles reach their own project only", () => {
    expect(can(eng, "stock.move", { projectId: "p1" })).toBe(true);
    expect(can(eng, "stock.move", { projectId: "p2" })).toBe(false);
  });

  it("a project-bound action without a resource is denied for scoped roles", () => {
    for (const action of PROJECT_BOUND) {
      if (roleAllows("SITE_ENGINEER", action) && action !== "custody.spend") {
        expect(can(eng, action), action).toBe(false);
        expect(can(eng, action, LIST), action).toBe(true);
      }
    }
  });

  it("assertCanInProject throws FORBIDDEN for a foreign project", () => {
    expect(() => assertCanInProject(eng, "stock.view", "p2")).toThrowError(/FORBIDDEN/);
    expect(() => assertCanInProject(eng, "stock.view", "p1")).not.toThrow();
  });

  it("unscoped roles are not limited by membership", () => {
    const sk = ctxOf("STOREKEEPER", { projectIds: [] });
    expect(can(sk, "stock.move", { projectId: "any" })).toBe(true);
    expect(can(ctxOf("MANAGER"), "project.view")).toBe(true);
  });

  it("scoped where fragments", () => {
    expect(scopedProjectWhere(eng)).toEqual({ members: { some: { userId: eng.userId } } });
    expect(scopedProjectWhere(ctxOf("ACCOUNTANT"))).toEqual({});
    expect(scopedStoreWhere(eng)).toEqual({ project: { members: { some: { userId: eng.userId } } } });
    expect(scopedStoreWhere(ctxOf("STOREKEEPER"))).toEqual({});
    const client = ctxOf("CLIENT", { clientId: "c1" });
    expect(scopedProjectWhere(client)).toEqual({ members: { some: { userId: client.userId } }, clientId: "c1" });
    // a client account not linked to a Client sees nothing
    expect(scopedProjectWhere(ctxOf("CLIENT")).clientId).toBe("__no_client__");
  });
});

describe("own-resource rules", () => {
  it("quotation.viewOwn needs the client's own id", () => {
    const client = ctxOf("CLIENT", { clientId: "c1", projectIds: ["p1"] });
    expect(can(client, "quotation.viewOwn", { clientId: "c1" })).toBe(true);
    expect(can(client, "quotation.viewOwn", { clientId: "c2" })).toBe(false);
    expect(can(ctxOf("CLIENT"), "quotation.viewOwn", LIST)).toBe(false); // no client link
  });

  it("custody.spend is the engineer's own account on their own project", () => {
    const eng = ctxOf("SITE_ENGINEER", { projectIds: ["p1"] });
    expect(can(eng, "custody.spend", { projectId: "p1", ownerUserId: eng.userId })).toBe(true);
    expect(can(eng, "custody.spend", { projectId: "p1", ownerUserId: "someone-else" })).toBe(false);
    expect(can(eng, "custody.spend", { projectId: "p2", ownerUserId: eng.userId })).toBe(false);
    expect(can(eng, "custody.spend", { projectId: "p1" })).toBe(false);
  });

  it("payroll.viewOwnPayslip only for the payslip owner", () => {
    const sk = ctxOf("STOREKEEPER");
    expect(can(sk, "payroll.viewOwnPayslip", { ownerUserId: sk.userId })).toBe(true);
    expect(can(sk, "payroll.viewOwnPayslip", { ownerUserId: "other" })).toBe(false);
  });
});

describe("client isolation", () => {
  const client = ctxOf("CLIENT", { clientId: "c1", projectIds: ["p1"] });
  const internal: Action[] = [
    "estimate.viewInternalCosts",
    "catalog.view",
    "payroll.prepare",
    "chat.internal",
    "stock.view",
    "finance.view",
    "custody.view",
    "dashboard.view",
    "audit.view",
  ];

  it("clients are denied every internal action", () => {
    for (const a of internal) expect(can(client, a, { projectId: "p1" }), a).toBe(false);
  });

  it("clients only get CLIENT-listed actions", () => {
    for (const a of ACTIONS) {
      if (!expectedRoles(a).includes("CLIENT")) expect(can(client, a, { projectId: "p1" }), a).toBe(false);
    }
  });

  it("assertCan throws a typed Forbidden", () => {
    expect(() => assertCan(client, "catalog.view")).toThrowError(/FORBIDDEN/);
  });
});

describe("account management escalation", () => {
  it("only OWNER manages privileged roles", () => {
    for (const target of ["OWNER", "MANAGER", "ACCOUNTANT"] as Role[]) {
      expect(canManageAccount("OWNER", target)).toBe(true);
      expect(canManageAccount("MANAGER", target)).toBe(false);
      expect(canManageAccount("ACCOUNTANT", target)).toBe(false);
    }
  });

  it("MANAGER manages field staff, designers and clients; ACCOUNTANT only clients", () => {
    for (const target of ["SITE_ENGINEER", "STOREKEEPER", "DESIGNER", "CLIENT"] as Role[]) {
      expect(canManageAccount("MANAGER", target)).toBe(true);
      expect(canManageAccount("ACCOUNTANT", target)).toBe(target === "CLIENT");
    }
  });

  it("non-office roles manage nobody", () => {
    for (const actor of ["SITE_ENGINEER", "STOREKEEPER", "DESIGNER", "CLIENT"] as Role[]) {
      for (const target of ROLES) expect(canManageAccount(actor, target)).toBe(false);
    }
  });
});

describe("settings classification", () => {
  it("money settings go to settings.money", () => {
    expect(settingActionFor("estimate.defaultSupervisionPct")).toBe("settings.money");
    expect(settingActionFor("finance.lock.overdueDays")).toBe("settings.money");
    expect(settingActionFor("payroll.daysPerMonth")).toBe("settings.money");
    expect(settingActionFor("attendance.radiusDefaultM")).toBe("settings.manage");
    expect(settingActionFor("estimate.validityDays")).toBe("settings.manage");
  });
});
