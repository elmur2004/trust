/**
 * Who still works here on a date, for jobs and lists that act on a site's team: the account is not switched off, and
 * the employee file (when there is one) is active and not past its last working day.
 */
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { asDbDate } from "@/lib/time";

export const stillWorksWhere = (workDate: string): Prisma.UserWhereInput => ({
  banned: false,
  OR: [
    { employee: { is: null } },
    { employee: { is: { isActive: true, OR: [{ endDate: null }, { endDate: { gte: asDbDate(workDate) } }] } } },
  ],
});

/** The engineers of a site on that date: team members who are still site engineers and still work here. */
export const siteEngineersWhere = (workDate: string): Prisma.ProjectMemberWhereInput => ({
  role: "SITE_ENGINEER",
  user: { role: "SITE_ENGINEER", ...stillWorksWhere(workDate) },
});
