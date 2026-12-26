/**
 * Central permission matrix. Mirrors docs/modules/01-auth-roles.md (table encoded in permissions.expected.ts).
 * Every server action / route handler calls assertCan first. Repos still apply scopedProjectWhere.
 *
 * Resource rules:
 * - Project-bound actions (PROJECT_BOUND) for scoped roles (SITE_ENGINEER, CLIENT) need either a `projectId`
 *   the user is a member of, or `{ list: true }` — an explicit promise that the caller reads through a scoped repo.
 *   Calling them with no resource is denied, so a forgotten projectId can never leak another site.
 * - "Own" actions (OWN_RULES) also need the owning user/client to match the ctx.
 */
import { Forbidden } from "@/lib/errors";

export const ROLES = ["OWNER", "MANAGER", "ACCOUNTANT", "SITE_ENGINEER", "STOREKEEPER", "DESIGNER", "CLIENT"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (x: unknown): x is Role => typeof x === "string" && (ROLES as readonly string[]).includes(x);

export interface Ctx {
  userId: string;
  role: Role;
  name?: string;
  locale?: "ar" | "en";
  employeeId?: string;
  clientId?: string;
  /** Project memberships; loaded for scoped roles only. */
  projectIds?: string[];
}

export interface Resource {
  projectId?: string;
  clientId?: string;
  ownerUserId?: string;
  /** Listing through a scoped repo (scopedProjectWhere) instead of one known project. */
  list?: true;
}

/** Convenience for list pages: `assertCan(ctx, "project.view", LIST)`. */
export const LIST: Resource = Object.freeze({ list: true });

const O = "OWNER" as const;
const M = "MANAGER" as const;
const A = "ACCOUNTANT" as const;
const SE = "SITE_ENGINEER" as const;
const SK = "STOREKEEPER" as const;
const DS = "DESIGNER" as const;
const C = "CLIENT" as const;

export const MATRIX = {
  // shells and cross-cutting
  "dashboard.view": [O, M, A],
  // the role boards (docs/modules/11): the owner sees every board (phase 9 Q6)
  "dashboard.owner": [O],
  "dashboard.manager": [O, M],
  "dashboard.accounts": [O, A],
  "approvals.view": [O, M, A],
  "audit.view": [O, M],
  "portal.view": [C],
  // catalog
  "catalog.view": [O, M, A],
  "catalog.edit": [O, M],
  // estimates
  "estimate.view": [O, M, A],
  "estimate.edit": [O, M],
  "estimate.approve": [O, M],
  "estimate.send": [O, M],
  "estimate.viewInternalCosts": [O, M],
  "estimate.recordClientDecision": [O, M], // staff record the client's decision (decision 2026-11-29, phase 2 Q1)
  "estimate.viewOwn": [C],
  "estimate.clientDecide": [C],
  // sales
  "quotation.manage": [O, M, A],
  "quotation.viewOwn": [C],
  "client.view": [O, M, A],
  "client.manage": [O, M],
  "visit.viewOwn": [SE, DS], // completion: a site visit assigned to me (address, outcome, photos), on the phone
  "service.manage": [O, M], // services price list (phase 3)
  // projects and stock
  "project.view": [O, M, A, SE, SK, C],
  "project.manage": [O, M],
  "inventory.view": [O, M, SK],
  "stock.view": [O, M, A, SE, SK],
  "stock.move": [O, M, SE, SK],
  "stock.adjust": [O, M],
  "stock.approveVariance": [O, M],
  "stock.transfer": [O, M, SK], // phase 4 Q9: transfers between stores are staff-only
  "project.members": [O, M], // phase 4: site team
  "changeOrder.manage": [O, M], // phase 4 Q6: draft, submit, record the client's decision
  "changeOrder.clientDecide": [C], // phase 7 Q13: the client accepts/rejects a submitted change order
  "purchase.request": [O, M, SE, SK], // phase 4 Q7: ask for materials for a site
  "purchase.approve": [O, M],
  "contractor.assign": [O, M], // phase 4: contractors on site
  "contractor.pay": [O, A],
  // attendance and HR
  "attendance.view": [O, M, A],
  "attendance.checkIn": [SE, SK],
  "attendance.reviewExceptions": [O, M, A],
  "attendance.importFingerprint": [O, M, A],
  "attendance.morningPost": [SE, SK], // phase 5: morning site status
  "attendance.manage": [O, M, A], // phase 5: manual close, leave records, devices

  "employee.view": [O, M, A],
  // tasks and reports
  "task.assign": [O, M],
  "task.view": [O, M, A, SE, SK], // phase 6: a site's tasks (field roles: their own sites)
  "task.complete": [SE, SK],
  "task.selfAdd": [SE, SK], // phase 6 Q3: add a task for yourself at the site you are checked in
  "report.submit": [SE],
  "report.view": [O, M, A, SE], // phase 6: engineers see their own reports
  "report.review": [O, M],
  // media
  "media.publishToClient": [O, M],
  "media.viewApproved": [C],
  "media.upload": [O, M, A, SE, SK], // phase 5: field photos (check-in selfie/site, receipts, reports)
  "media.clientUpload": [C], // completion: a photo or document the client attaches in their own project's chat
  "media.download": [O, M, C], // phase 6: zip of photos (staff: stored copies; client: watermarked approved)
  // finance
  "finance.view": [O, M, A],
  "finance.manage": [O, A],
  "invoice.viewOwn": [C],
  "portal.lock": [O, A],
  // custody
  "custody.view": [O, M, A],
  "custody.spend": [SE],
  "custody.settle": [O, A],
  // payroll
  "payroll.prepare": [O, A],
  "payroll.reviewManager": [O, M],
  "payroll.approveOwner": [O],
  "payroll.viewOwnPayslip": [O, M, A, SE, SK, DS],
  "payroll.view": [O, M, A], // phase 8: runs, payslips under review
  "payroll.policy": [O], // phase 8 Q1: the owner writes the policy (each save is a new version)
  "payroll.dispute": [M, A, SE, SK, DS], // phase 8: an employee disputes a line of their own payslip
  "employee.manage": [O, A], // phase 8: employee files, salary history, bank details
  "overtime.request": [O, M, A], // phase 8 Q9: HR/manager records overtime for an employee
  "overtime.approve": [O, M],
  // settings and users
  "settings.manage": [O, M],
  "settings.money": [O, A],
  "user.manageStaff": [O, M],
  "user.manageClientAccounts": [O, M, A],
  "user.resetPassword": [O, M, A],
  "user.revokeSessions": [O, M],
  // chat
  "chat.internal": [O, M, A, SE, SK],
  "chat.client": [O, M, A, SE, C],
  "chat.moderate": [O, M], // phase 7: delete others' messages in a project chat
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof MATRIX;
export const ACTIONS = Object.keys(MATRIX) as Action[];

/** Roles that only see projects they are a ProjectMember of (docs/modules/01-auth-roles.md "Scope"). */
export const SCOPED_ROLES: readonly Role[] = [SE, C];
export const isScoped = (role: Role) => SCOPED_ROLES.includes(role);

/** Actions that always concern one project's data. */
export const PROJECT_BOUND: ReadonlySet<Action> = new Set<Action>([
  "project.view",
  "stock.view",
  "stock.move",
  "purchase.request",
  "attendance.checkIn",
  "attendance.morningPost",
  "task.view",
  "task.complete",
  "task.selfAdd",
  "report.submit",
  "report.view",
  "media.download",
  "media.viewApproved",
  "media.upload",
  "invoice.viewOwn",
  "estimate.viewOwn",
  "estimate.clientDecide",
  "custody.spend",
  "chat.internal",
  "chat.client",
  "media.clientUpload",
  "changeOrder.clientDecide",
]);

/** Extra ownership rules for "own" actions (applied after the role check). */
const OWN_RULES: Partial<Record<Action, (ctx: Ctx, r: Resource) => boolean>> = {
  "quotation.viewOwn": (ctx, r) => !!ctx.clientId && (r.list === true || r.clientId === ctx.clientId),
  "custody.spend": (ctx, r) => r.list === true || r.ownerUserId === ctx.userId,
  "payroll.viewOwnPayslip": (ctx, r) => r.list === true || r.ownerUserId === ctx.userId,
  "payroll.dispute": (ctx, r) => r.ownerUserId === ctx.userId,
  "visit.viewOwn": (ctx, r) => r.list === true || r.ownerUserId === ctx.userId,
};

/** Pure role membership — what the doc table says, before any resource rule. */
export function roleAllows(role: Role, action: Action): boolean {
  return (MATRIX[action] as readonly Role[]).includes(role);
}

export function can(ctx: Ctx, action: Action, resource?: Resource): boolean {
  if (!roleAllows(ctx.role, action)) return false;
  const r = resource ?? {};

  if (isScoped(ctx.role) && PROJECT_BOUND.has(action)) {
    if (r.projectId !== undefined) {
      if (!(ctx.projectIds ?? []).includes(r.projectId)) return false;
    } else if (r.list !== true) {
      return false; // forgot the resource: deny rather than leak
    }
  }

  const rule = OWN_RULES[action];
  return rule ? rule(ctx, r) : true;
}

export function assertCan(ctx: Ctx, action: Action, resource?: Resource): void {
  if (!can(ctx, action, resource)) throw Forbidden();
}

export function assertCanInProject(ctx: Ctx, action: Action, projectId: string): void {
  assertCan(ctx, action, { projectId });
}

/** Prisma `where` fragment for Project-scoped reads. Use with every Project / project-child query. */
export interface ScopedProjectWhere {
  members?: { some: { userId: string } };
  clientId?: string;
}

/** A client must also own the project: membership alone never exposes another client's site. */
const NO_CLIENT = "__no_client__";

export function scopedProjectWhere(ctx: Ctx): ScopedProjectWhere {
  if (!isScoped(ctx.role)) return {};
  const members = { some: { userId: ctx.userId } };
  return ctx.role === "CLIENT" ? { members, clientId: ctx.clientId ?? NO_CLIENT } : { members };
}

/** Prisma `where` fragment for Store reads: scoped roles only see stores of their own sites (never CENTRAL). */
export function scopedStoreWhere(ctx: Ctx): { project?: ScopedProjectWhere } {
  return isScoped(ctx.role) ? { project: scopedProjectWhere(ctx) } : {};
}

// ───────────────────────── account management (escalation rules) ─────────────────────────

/** Roles only the OWNER may grant, change or reset (decision 2026-11-28, docs/00-requirements.md §5). */
export const PRIVILEGED_ROLES: readonly Role[] = [O, M, A];

/**
 * May `actor` manage an account whose role is `targetRole` (create, change role to/from, reset password, deactivate)?
 * Self-management and "last OWNER" are checked in users/service (they need ids / a count).
 */
export function canManageAccount(actor: Role, targetRole: Role): boolean {
  if (actor === O) return true;
  if (PRIVILEGED_ROLES.includes(targetRole)) return false;
  if (actor === M) return true; // SITE_ENGINEER, STOREKEEPER, DESIGNER, CLIENT
  if (actor === A) return targetRole === C;
  return false;
}

// ───────────────────────── settings classification ─────────────────────────

const MONEY_SETTING_PREFIXES = ["finance.", "payroll.", "services."] as const;
// keys that change pay or a cash control are money settings too (phase 9 review; owner to confirm)
const MONEY_SETTING_KEYS = new Set([
  "estimate.defaultSupervisionPct",
  "attendance.travelCountsAsWork",
  "attendance.travelCapMin",
  "custody.requireReceiptPhoto",
]);

/** Which permission edits a setting key: money settings belong to OWNER/ACCOUNTANT, the rest to OWNER/MANAGER. */
export function settingActionFor(key: string): Extract<Action, "settings.manage" | "settings.money"> {
  if (MONEY_SETTING_KEYS.has(key) || MONEY_SETTING_PREFIXES.some((p) => key.startsWith(p))) return "settings.money";
  return "settings.manage";
}
