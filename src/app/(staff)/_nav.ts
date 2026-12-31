/**
 * The office side of TRUST as a launcher (design system §5): the first screen shows one icon per app, opening an app
 * shows the icons of its pages, and the top bar lists the pages of the app you are in. A page shows when the role has
 * ANY of its actions; an app with nothing to show is left out; an app with one page opens it directly.
 */
import { roleAllows, type Action, type Role } from "@/lib/auth/permissions";

export type NavIcon =
  | "approvals"
  | "attendance"
  | "audit"
  | "bills"
  | "calendar"
  | "catalog"
  | "categories"
  | "chats"
  | "clients"
  | "company"
  | "contractors"
  | "custody"
  | "dashboard"
  | "employees"
  | "estimates"
  | "excel"
  | "exceptions"
  | "finance"
  | "fingerprint"
  | "hr"
  | "inventory"
  | "invoices"
  | "items"
  | "labor"
  | "locks"
  | "materials"
  | "media"
  | "month"
  | "notifications"
  | "overtime"
  | "pay"
  | "payments"
  | "payroll"
  | "place"
  | "policy"
  | "positions"
  | "projects"
  | "quotations"
  | "regions"
  | "reports"
  | "rules"
  | "sales"
  | "services"
  | "settings"
  | "sheet"
  | "stores"
  | "suppliers"
  | "tasks"
  | "templates"
  | "terms"
  | "units"
  | "users"
  | "visits";

export interface NavPage {
  key: string; // i18n key under nav.*
  href: string;
  icon: NavIcon;
  actions: Action[];
}

export interface NavApp {
  key: string; // i18n key under nav.apps.* and the address of its icons, /home/<key>
  icon: NavIcon;
  pages: NavPage[];
}

/** Work waiting for this user, by page key (e.g. approvals at their step). */
export type NavBadges = Partial<Record<string, number>>;

export const HOME = "/home";

const page = (key: string, href: string, icon: NavIcon, ...actions: Action[]): NavPage => ({
  key,
  href,
  icon,
  actions,
});

/** In the order the work runs: what needs a look, selling, pricing, the sites, the people, the money, the setup. */
export const APPS: NavApp[] = [
  { key: "dashboard", icon: "dashboard", pages: [page("dashboard", "/dashboard", "dashboard", "dashboard.view")] },
  { key: "approvals", icon: "approvals", pages: [page("approvals", "/approvals", "approvals", "approvals.view")] },
  {
    key: "sales",
    icon: "sales",
    pages: [
      page("clients", "/clients", "clients", "client.view"),
      page("visits", "/visits", "visits", "client.view"),
      page("quotations", "/quotations", "quotations", "quotation.manage"),
    ],
  },
  {
    key: "estimates",
    icon: "estimates",
    pages: [
      page("estimates", "/estimates", "estimates", "estimate.view"),
      page("estimateTemplates", "/estimates/templates", "templates", "estimate.view"),
      page("estimateImport", "/estimates/import", "excel", "estimate.edit"),
    ],
  },
  {
    key: "catalog",
    icon: "catalog",
    pages: [
      page("items", "/catalog/items", "items", "catalog.view"),
      page("materials", "/catalog/materials", "materials", "catalog.view"),
      page("labor", "/catalog/labor", "labor", "catalog.view"),
      page("contractors", "/catalog/contractors", "contractors", "catalog.view"),
      page("suppliers", "/catalog/suppliers", "suppliers", "catalog.view"),
      page("categories", "/catalog/categories", "categories", "catalog.view"),
      page("units", "/catalog/units", "units", "catalog.view"),
      page("regions", "/catalog/regions", "regions", "catalog.view"),
      page("catalogImport", "/catalog/import", "excel", "catalog.edit"),
    ],
  },
  {
    key: "projects",
    icon: "projects",
    pages: [
      page("projects", "/projects", "projects", "project.manage", "finance.view"),
      page("tasks", "/tasks", "tasks", "task.assign"),
      page("reports", "/reports", "reports", "report.review"),
      page("reportsMonth", "/reports/month", "month", "report.review"),
    ],
  },
  { key: "inventory", icon: "inventory", pages: [page("inventory", "/inventory", "inventory", "inventory.view")] },
  // every office role; engineers and clients read chats in their own apps
  { key: "chats", icon: "chats", pages: [page("chats", "/chats", "chats", "dashboard.view")] },
  {
    key: "hr",
    icon: "hr",
    pages: [
      page("attendance", "/attendance", "attendance", "attendance.view"),
      page("attendanceExceptions", "/attendance/exceptions", "exceptions", "attendance.reviewExceptions"),
      page("attendanceSheet", "/attendance/sheet", "sheet", "attendance.view"),
      page("fingerprint", "/attendance/fingerprint", "fingerprint", "attendance.importFingerprint"),
      page("employees", "/hr/employees", "employees", "employee.view"),
      page("payroll", "/payroll", "payroll", "payroll.view"),
      page("overtime", "/payroll/overtime", "overtime", "payroll.view"),
      page("payrollPolicy", "/payroll/policy", "policy", "payroll.view"),
    ],
  },
  {
    key: "finance",
    icon: "finance",
    pages: [
      page("invoices", "/finance/invoices", "invoices", "finance.view"),
      page("payments", "/finance/payments", "payments", "finance.view"),
      page("bills", "/finance/bills", "bills", "finance.view"),
      page("contractorPayments", "/finance/contractor-payments", "pay", "finance.view"),
      page("positions", "/finance/positions", "positions", "finance.view"),
      page("custody", "/custody", "custody", "custody.view"),
      page("locks", "/finance/locks", "locks", "finance.view"),
    ],
  },
  {
    key: "settings",
    icon: "settings",
    pages: [
      page("users", "/settings/users", "users", "user.manageStaff", "user.manageClientAccounts"),
      page("services", "/settings/services", "services", "quotation.manage"),
      page("settingsCompany", "/settings/company", "company", "settings.manage"),
      page("settingsEstimates", "/settings/estimates", "rules", "settings.manage", "settings.money"),
      page("settingsAttendance", "/settings/attendance", "place", "settings.manage", "settings.money"),
      page("settingsFinance", "/settings/finance", "terms", "settings.manage", "settings.money"),
      page("settingsStores", "/settings/stores", "stores", "settings.manage"),
      page("settingsMedia", "/settings/media", "media", "settings.manage"),
      page("settingsNotifications", "/settings/notifications", "notifications", "settings.manage"),
      page("calendar", "/settings/calendar", "calendar", "settings.manage"),
      page("settings", "/settings", "settings", "settings.manage", "settings.money"),
      page("audit", "/audit", "audit", "audit.view"),
    ],
  },
];

export function appsFor(role: Role): NavApp[] {
  return APPS.map((a) => ({
    ...a,
    pages: a.pages.filter((p) => p.actions.some((x) => roleAllows(role, x))),
  })).filter((a) => a.pages.length > 0);
}

/** Where an app's icon leads: to the icons under it, or straight to its only page. */
export const appHref = (app: NavApp) => (app.pages.length === 1 ? app.pages[0]!.href : `${HOME}/${app.key}`);
