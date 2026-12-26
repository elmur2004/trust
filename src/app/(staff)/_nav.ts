/**
 * Staff sidebar config, grouped by who does the work (design system §5): home, sales (a client from first call to
 * estimate), projects (site work and stores), HR, finance, settings. An item shows when the role has ANY of its
 * actions. `ready: false` items render disabled with a "قريبًا" chip.
 */
import { roleAllows, type Action, type Role } from "@/lib/auth/permissions";

export type NavIcon =
  | "home"
  | "inbox"
  | "users"
  | "file"
  | "calculator"
  | "book"
  | "building"
  | "check"
  | "visit"
  | "report"
  | "box"
  | "clock"
  | "id"
  | "wallet"
  | "coins"
  | "banknote"
  | "settings"
  | "user-cog"
  | "history"
  | "chat";

export interface NavItem {
  key: string; // i18n key under nav.*
  href: string;
  icon: NavIcon;
  actions: Action[];
  ready: boolean;
}

export interface NavGroup {
  key: string; // i18n key under nav.groups.*
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    key: "home",
    items: [
      { key: "dashboard", href: "/dashboard", icon: "home", actions: ["dashboard.view"], ready: true },
      { key: "approvals", href: "/approvals", icon: "inbox", actions: ["approvals.view"], ready: true },
    ],
  },
  {
    key: "sales",
    items: [
      { key: "clients", href: "/clients", icon: "users", actions: ["client.view"], ready: true },
      { key: "visits", href: "/visits", icon: "visit", actions: ["client.view"], ready: true },
      { key: "quotations", href: "/quotations", icon: "file", actions: ["quotation.manage"], ready: true },
      { key: "estimates", href: "/estimates", icon: "calculator", actions: ["estimate.view"], ready: true },
      { key: "catalog", href: "/catalog/items", icon: "book", actions: ["catalog.view"], ready: true },
    ],
  },
  {
    key: "projects",
    items: [
      {
        key: "projects",
        href: "/projects",
        icon: "building",
        actions: ["project.manage", "finance.view"],
        ready: true,
      },
      { key: "tasks", href: "/tasks", icon: "check", actions: ["task.assign"], ready: true },
      { key: "reports", href: "/reports", icon: "report", actions: ["report.review"], ready: true },
      // every office role; engineers and clients read chats in their own apps
      { key: "chats", href: "/chats", icon: "chat", actions: ["dashboard.view"], ready: true },
      { key: "inventory", href: "/inventory", icon: "box", actions: ["inventory.view"], ready: true },
    ],
  },
  {
    key: "hr",
    items: [
      { key: "attendance", href: "/attendance", icon: "clock", actions: ["attendance.view"], ready: true },
      { key: "employees", href: "/hr/employees", icon: "id", actions: ["employee.view"], ready: true },
      { key: "payroll", href: "/payroll", icon: "wallet", actions: ["payroll.view"], ready: true },
    ],
  },
  {
    key: "finance",
    items: [
      { key: "finance", href: "/finance/invoices", icon: "banknote", actions: ["finance.view"], ready: true },
      { key: "custody", href: "/custody", icon: "coins", actions: ["custody.view"], ready: true },
    ],
  },
  {
    key: "settings",
    items: [
      {
        key: "users",
        href: "/settings/users",
        icon: "user-cog",
        actions: ["user.manageStaff", "user.manageClientAccounts"],
        ready: true,
      },
      {
        key: "settings",
        href: "/settings",
        icon: "settings",
        actions: ["settings.manage", "settings.money"],
        ready: true,
      },
      { key: "audit", href: "/audit", icon: "history", actions: ["audit.view"], ready: true },
    ],
  },
];

export function navFor(role: Role): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.actions.some((a) => roleAllows(role, a))) })).filter(
    (g) => g.items.length > 0,
  );
}
