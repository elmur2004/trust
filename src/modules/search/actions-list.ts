/** "New …" shortcuts for Ctrl+K and the top bar. Pure (the shells are client components): filtered by role. */
import { roleAllows, type Action, type Role } from "@/lib/auth/permissions";

const QUICK: { key: "client" | "estimate" | "quotation" | "project" | "payment"; action: Action; href: string }[] = [
  { key: "client", action: "client.manage", href: "/clients?new=1" },
  { key: "estimate", action: "estimate.edit", href: "/estimates?new=1" },
  { key: "quotation", action: "quotation.manage", href: "/quotations?new=1" },
  { key: "project", action: "project.manage", href: "/projects?new=1" },
  { key: "payment", action: "finance.manage", href: "/finance/payments?new=1" },
];

/** The pages that take `?new=1` are office pages, so field and portal roles get none. */
export const quickActions = (role: Role) =>
  QUICK.filter((q) => roleAllows(role, q.action)).map(({ key, href }) => ({ key, href }));
