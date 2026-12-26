/**
 * Approval subject handlers (.claude/skills/approval-flow). A module registers its handler in
 * `src/modules/<module>/approval.ts`; `handlers.ts` imports them all so `decide()` can find them.
 * Handlers run inside the decide() transaction and must not import approvals/service (no cycles).
 */
import type { ApprovalSubject } from "@/generated/prisma/client";
import type { Action, Ctx, Role } from "@/lib/auth/permissions";
import type { Tx } from "@/lib/db";

export interface ApprovalRequestRow {
  id: string;
  subjectType: ApprovalSubject;
  subjectId: string;
  requestedById: string;
  projectId: string | null;
  data: unknown;
}

export interface ApprovalHandler {
  /** Ordered steps; OWNER may decide any step. */
  steps: { role: Role }[];
  /** Permission needed to see and decide this type in the inbox. */
  permission: Action;
  /** Link to the subject (relative URL). */
  href: (req: ApprovalRequestRow) => string;
  /** False when the subject cannot be edited and sent again: the inbox offers approve or reject only. */
  returnable?: boolean;
  onApproved: (tx: Tx, ctx: Ctx, req: ApprovalRequestRow) => Promise<void>;
  /** REJECTED or RETURNED ("return for changes"); the comment is required. */
  onRejected: (tx: Tx, ctx: Ctx, req: ApprovalRequestRow, comment: string, returned: boolean) => Promise<void>;
}

export const registry: Partial<Record<ApprovalSubject, ApprovalHandler>> = {};

export function registerApproval(type: ApprovalSubject, handler: ApprovalHandler) {
  registry[type] = handler;
}
