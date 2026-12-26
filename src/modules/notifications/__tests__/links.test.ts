import { describe, expect, it } from "vitest";
import { ROLES, type Role } from "@/lib/auth/permissions";
import { canOpenPath } from "@/lib/auth/routing";
import { hrefForRole } from "../links";

const office: Role[] = ["OWNER", "MANAGER", "ACCOUNTANT"];

describe("hrefForRole: one stored address, the right page for each reader", () => {
  it("keeps an address the reader can open", () => {
    expect(hrefForRole("MANAGER", "/approvals")).toBe("/approvals");
    expect(hrefForRole("SITE_ENGINEER", "/field/ping/p1")).toBe("/field/ping/p1");
    expect(hrefForRole("CLIENT", "/portal/gallery")).toBe("/portal/gallery");
    expect(hrefForRole("STOREKEEPER", "/inventory?tab=transfers")).toBe("/inventory?tab=transfers");
  });
  it("sends the engineer and the storekeeper to the field page of an office subject", () => {
    expect(hrefForRole("SITE_ENGINEER", "/projects/p1/store?tab=requests")).toBe(
      "/field/store?project=p1&tab=requests",
    );
    expect(hrefForRole("STOREKEEPER", "/projects/p1/store")).toBe("/field/store?project=p1");
    expect(hrefForRole("SITE_ENGINEER", "/visits/v1")).toBe("/field/visits/v1");
    expect(hrefForRole("DESIGNER", "/visits?visit=v1")).toBe("/field/visits/v1");
    expect(hrefForRole("SITE_ENGINEER", "/clients/c1?visit=v1")).toBe("/field/visits/v1");
    expect(hrefForRole("MANAGER", "/clients/c1?visit=v1")).toBe("/clients/c1?visit=v1");
    expect(hrefForRole("SITE_ENGINEER", "/clients/c1")).toBeNull();
    expect(hrefForRole("SITE_ENGINEER", "/projects/p1/chat?tab=client")).toBe("/field/chat?project=p1&tab=client");
    expect(hrefForRole("SITE_ENGINEER", "/custody/e1")).toBe("/field/custody");
  });
  it("sends office roles to their own page of a field subject", () => {
    for (const r of office) expect(hrefForRole(r, "/field/payslip/s1")).toBe("/hr/my-payslip/s1");
    expect(hrefForRole("MANAGER", "/field/store?project=p1&tab=requests")).toBe("/projects/p1/store?tab=requests");
    expect(hrefForRole("MANAGER", "/field/visits/v1")).toBe("/visits?visit=v1");
  });
  it("opens one payslip address on each role's own screen", () => {
    expect(hrefForRole("ACCOUNTANT", "/hr/my-payslip/s1")).toBe("/hr/my-payslip/s1");
    expect(hrefForRole("STOREKEEPER", "/hr/my-payslip/s1")).toBe("/field/payslip/s1");
  });
  it("sends the client to the portal page of a project", () => {
    expect(hrefForRole("CLIENT", "/projects/p1/chat")).toBe("/portal/p1/chat");
    expect(hrefForRole("CLIENT", "/projects/p1/change-orders")).toBe("/portal/p1/estimate");
    expect(hrefForRole("CLIENT", "/projects/p1/store")).toBeNull();
    expect(hrefForRole("CLIENT", "/payroll/r1")).toBeNull();
  });
  it("gives no link where the role has no page or no permission", () => {
    expect(hrefForRole("SITE_ENGINEER", "/payroll/r1")).toBeNull();
    expect(hrefForRole("ACCOUNTANT", "/inventory")).toBeNull(); // inventory.view: owner, manager, storekeeper
    expect(hrefForRole("OWNER", "/field/ping/p1")).toBeNull();
    expect(hrefForRole("MANAGER", null)).toBeNull();
  });
  it("never opens another origin, and every answer is a page the role may open", () => {
    const urls = [
      "/approvals",
      "/projects/p1/store",
      "/projects/p1/tasks",
      "/projects/p1/photos",
      "/projects/p1/reports",
      "/projects/p1/chat",
      "/projects/p1",
      "/visits/v1",
      "/visits",
      "/chats/c1",
      "/hr/my-payslip",
      "/custody",
      "/field/payslip",
      "/field/store",
      "/field/tasks",
      "/field/report",
      "/field/chat/c1",
      "/field/visits",
      "/portal/p1",
      "/inventory",
      "/settings/users",
      "//evil.example/x",
      "https://evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
    ];
    for (const role of ROLES)
      for (const u of urls) {
        const h = hrefForRole(role, u);
        if (h === null) continue;
        expect(h.startsWith("/") && !h.startsWith("//"), `${role} ${u} → ${h}`).toBe(true);
        expect(canOpenPath(role, h.split("?")[0]!), `${role} ${u} → ${h}`).toBe(true);
      }
    for (const role of ROLES) for (const bad of urls.slice(-4)) expect(hrefForRole(role, bad)).toBeNull();
  });
});
