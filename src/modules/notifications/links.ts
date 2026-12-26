/**
 * Where a notification opens for the person reading it. One event is often written once for people in different apps
 * (the engineer on site and the manager in the office), so the stored `url` names the subject in one of them and this
 * maps it to the page the reader's role can really open. An address the role has no page for becomes null: the row
 * still shows, without a link that would bounce the reader back to the home page.
 */
import { roleAllows, type Action, type Role } from "@/lib/auth/permissions";
import { canOpenPath, safeNext } from "@/lib/auth/routing";

type Rule = [from: RegExp, to: (id: string, q: URLSearchParams) => string | null];

const withQuery = (path: string, q: Record<string, string | null | undefined>) => {
  const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
  return p.size ? `${path}?${p}` : path;
};

/** Office addresses → the field app (engineer, storekeeper, designer). */
const TO_FIELD: Rule[] = [
  [/^\/projects\/([^/]+)\/store$/, (id, q) => withQuery("/field/store", { project: id, tab: q.get("tab") })],
  [/^\/projects\/([^/]+)\/tasks$/, (id) => withQuery("/field/tasks", { project: id })],
  [/^\/projects\/([^/]+)\/photos$/, (id) => withQuery("/field/photos", { projectId: id })],
  [/^\/projects\/([^/]+)\/reports$/, () => "/field/report"],
  [/^\/projects\/([^/]+)\/chat$/, (id, q) => withQuery("/field/chat", { project: id, tab: q.get("tab") })],
  [/^\/chats\/([^/]+)$/, (id) => `/field/chat/${id}`],
  [/^\/visits\/([^/]+)$/, (id) => `/field/visits/${id}`],
  // a client's page, named for a visit on it: the field opens the visit
  [/^\/clients\/[^/]+$/, (_, q) => (q.get("visit") ? `/field/visits/${q.get("visit")}` : null)],
  [/^\/visits$/, (_, q) => (q.get("visit") ? `/field/visits/${q.get("visit")}` : "/field/visits")],
  [/^\/hr\/my-payslip\/([^/]+)$/, (id) => `/field/payslip/${id}`],
  [/^\/hr\/my-payslip$/, () => "/field/payslip"],
  [/^\/custody(?:\/[^/]+)?$/, () => "/field/custody"],
];

/** Field addresses → the office app (owner, manager, accountant). */
const TO_OFFICE: Rule[] = [
  [/^\/field\/payslip\/([^/]+)$/, (id) => `/hr/my-payslip/${id}`],
  [/^\/field\/payslip$/, () => "/hr/my-payslip"],
  [
    /^\/field\/store$/,
    (_, q) =>
      q.get("project")
        ? withQuery(`/projects/${q.get("project")}/store`, { tab: q.get("tab") })
        : withQuery("/inventory", { tab: q.get("tab") }),
  ],
  [/^\/field\/tasks$/, (_, q) => (q.get("project") ? `/projects/${q.get("project")}/tasks` : "/tasks")],
  [/^\/field\/report$/, () => "/reports"],
  [/^\/field\/chat\/([^/]+)$/, (id) => `/chats/${id}`],
  [/^\/field\/chat$/, (_, q) => (q.get("project") ? `/projects/${q.get("project")}/chat` : "/chats")],
  [/^\/field\/visits\/([^/]+)$/, (id) => withQuery("/visits", { visit: id })],
  [/^\/field\/visits$/, () => "/visits"],
  [/^\/field\/custody$/, () => "/custody"],
];

/** Office addresses → the client portal. */
const TO_PORTAL: Rule[] = [
  [/^\/projects\/([^/]+)$/, (id) => `/portal/${id}`],
  [/^\/projects\/([^/]+)\/chat$/, (id) => `/portal/${id}/chat`],
  [/^\/projects\/([^/]+)\/photos$/, (id) => `/portal/${id}/gallery`],
  [/^\/projects\/([^/]+)\/finance$/, (id) => `/portal/${id}/invoices`],
  // the client answers a change order on the estimate page
  [/^\/projects\/([^/]+)\/change-orders(?:\/[^/]+)?$/, (id) => `/portal/${id}/estimate`],
];

/** Office pages that need more than "a staff role": the reader without the permission gets no link. */
const PAGE_ACTION: [RegExp, Action][] = [
  [/^\/approvals/, "approvals.view"],
  [/^\/inventory/, "inventory.view"],
  [/^\/tasks/, "task.view"],
  [/^\/reports/, "report.view"],
  [/^\/audit/, "audit.view"],
  [/^\/settings\/users/, "user.manageClientAccounts"],
];

/** The address `url` should open for `role`, or null when that role has no page for it. */
export function hrefForRole(role: Role, url: string | null | undefined): string | null {
  const safe = safeNext(url);
  if (!safe) return null;
  const at = (s: string) => new URL(s, "http://x.invalid");
  const allowed = (s: string) =>
    canOpenPath(role, at(s).pathname) && PAGE_ACTION.every(([re, a]) => !re.test(at(s).pathname) || roleAllows(role, a))
      ? s
      : null;
  if (canOpenPath(role, at(safe).pathname)) return allowed(safe);
  const rules =
    role === "CLIENT" ? TO_PORTAL : ["OWNER", "MANAGER", "ACCOUNTANT"].includes(role) ? TO_OFFICE : TO_FIELD;
  for (const [re, to] of rules) {
    const m = at(safe).pathname.match(re);
    if (!m) continue;
    const out = to(m[1] ?? "", at(safe).searchParams);
    return out ? allowed(out) : null;
  }
  return null;
}
