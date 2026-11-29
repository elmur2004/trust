/** Approvals inbox: open requests the user can decide now (their role is the current step, or OWNER). */
import "server-only";
import type { ApprovalSubject } from "@/generated/prisma/client";
import { assertCan, can, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import "./handlers";
import { registry } from "./registry";

export interface InboxItem {
  id: string;
  subjectType: ApprovalSubject;
  summary: string;
  requestedBy: string | null;
  createdAt: string;
  href: string;
  amount: string | null;
  stepRole: string;
  canDecide: boolean;
}

export async function listInbox(ctx: Ctx, opts: { type?: ApprovalSubject } = {}): Promise<InboxItem[]> {
  assertCan(ctx, "approvals.view");
  const types = (Object.keys(registry) as ApprovalSubject[]).filter((k) => can(ctx, registry[k]!.permission));
  if (types.length === 0) return [];
  const rows = await db.approvalRequest.findMany({
    where: { status: "PENDING", subjectType: { in: opts.type ? types.filter((t) => t === opts.type) : types } },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: { steps: { orderBy: { stepNo: "asc" } } },
  });
  const users = new Map(
    (
      await db.user.findMany({
        where: { id: { in: rows.map((r) => r.requestedById) } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  return rows.map((r) => {
    const step = r.steps.find((s) => s.stepNo === r.currentStep);
    const data = (r.data ?? {}) as { grandTotal?: string; amount?: string; overCost?: string | null };
    return {
      id: r.id,
      subjectType: r.subjectType,
      summary: r.summary,
      requestedBy: users.get(r.requestedById) ?? null,
      createdAt: r.createdAt.toISOString(),
      href: registry[r.subjectType]!.href({ ...r }),
      amount: data.grandTotal ?? data.amount ?? data.overCost ?? null,
      stepRole: step?.requiredRole ?? "",
      canDecide: !!step && (ctx.role === "OWNER" || ctx.role === step.requiredRole),
    };
  });
}

/** Requests whose current step this user may decide, counted in SQL per type (exact past any list limit). */
export async function inboxCounts(ctx: Ctx): Promise<Partial<Record<ApprovalSubject, number>>> {
  if (!can(ctx, "approvals.view")) return {};
  const types = (Object.keys(registry) as ApprovalSubject[]).filter((k) => can(ctx, registry[k]!.permission));
  if (types.length === 0) return {};
  const rows = await db.$queryRaw<{ t: ApprovalSubject; n: number }[]>`
    SELECT r."subjectType" AS t, count(*)::int AS n
    FROM "ApprovalRequest" r
    JOIN "ApprovalStep" s ON s."requestId" = r."id" AND s."stepNo" = r."currentStep"
    WHERE r."status" = 'PENDING' AND r."subjectType"::text = ANY(${types as string[]})
      AND (${ctx.role} = 'OWNER' OR s."requiredRole"::text = ${ctx.role})
    GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.t, r.n]));
}
