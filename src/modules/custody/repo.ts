/** Custody reads: the engineer's own account; the accountant's exception-first overview and account sheet. */
import "server-only";
import { assertCan, type Ctx } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { NotFound } from "@/lib/errors";
import { round2, sum } from "@/lib/money";
import { spendSeen } from "./seen";

const txSelect = {
  id: true,
  type: true,
  status: true,
  amount: true,
  category: true,
  note: true,
  occurredAt: true,
  rejectReason: true,
  reversesTxId: true,
  invoiceAssetId: true,
  settlementId: true,
  project: { select: { id: true, name: true } },
  reversedBy: { select: { id: true } },
} as const;

/** Field "العهدة": balance, pending spends, the recent history, the sites to spend on, categories. */
export async function myCustody(ctx: Ctx) {
  assertCan(ctx, "custody.spend", { list: true, ownerUserId: ctx.userId });
  const emp = await db.employee.findUnique({ where: { userId: ctx.userId }, select: { id: true } });
  const acc = emp
    ? await db.custodyAccount.findUnique({ where: { employeeId: emp.id }, select: { id: true, balance: true } })
    : null;
  const { pending, history } = await accountTxs(acc?.id, 40);
  const projects = await db.project.findMany({
    // a handed-over site still takes the last small jobs until it is closed (recordSpend)
    where: { status: { in: ["ACTIVE", "ON_HOLD", "HANDED_OVER"] }, members: { some: { userId: ctx.userId } } },
    select: { id: true, name: true, code: true },
    orderBy: { code: "asc" },
  });
  return {
    balance: acc?.balance.toFixed(2) ?? "0.00",
    pending,
    history,
    projects,
  };
}

/** Every pending spend, however old; the limit is for the decided history only. */
async function accountTxs(accountId: string | undefined, historyLimit: number) {
  if (!accountId) return { pending: [], history: [] };
  const [pending, history] = await Promise.all([
    db.custodyTransaction.findMany({
      where: { accountId, status: "PENDING" },
      orderBy: { occurredAt: "desc" },
      select: txSelect,
    }),
    db.custodyTransaction.findMany({
      where: { accountId, status: { not: "PENDING" } },
      orderBy: { occurredAt: "desc" },
      take: historyLimit,
      select: txSelect,
    }),
  ]);
  return { pending: pending.map(dto), history: history.map(dto) };
}

const dto = (t: {
  id: string;
  type: string;
  status: string;
  amount: { toFixed(n: number): string };
  category: string | null;
  note: string | null;
  occurredAt: Date;
  rejectReason: string | null;
  reversesTxId: string | null;
  invoiceAssetId: string | null;
  settlementId: string | null;
  project: { id: string; name: string } | null;
  reversedBy: { id: string } | null;
}) => ({
  id: t.id,
  type: t.type,
  status: t.status,
  amount: t.amount.toFixed(2),
  category: t.category,
  note: t.note,
  occurredAt: t.occurredAt.toISOString(),
  rejectReason: t.rejectReason,
  correction: !!t.reversesTxId,
  corrected: !!t.reversedBy,
  photoId: t.invoiceAssetId,
  settled: !!t.settlementId,
  project: t.project,
  /** Sent back with a review, so that a spend edited meanwhile is not decided on the old figures. */
  seen: spendSeen({ ...t, projectId: t.project?.id ?? null }),
});
export type CustodyTxDTO = ReturnType<typeof dto>;

/** Accountant overview: every employee with an account or pending spends, pending first. */
export async function custodyOverview(ctx: Ctx) {
  assertCan(ctx, "custody.view");
  const accounts = await db.custodyAccount.findMany({
    select: {
      id: true,
      balance: true,
      employee: { select: { id: true, fullName: true, user: { select: { role: true } } } },
      txs: { where: { status: "PENDING" }, select: { amount: true } },
      settlements: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });
  // site engineers without an account yet are listed too (an advance opens the account)
  const others = await db.employee.findMany({
    where: { isActive: true, custodyAccount: null, user: { role: "SITE_ENGINEER", banned: false } },
    select: { id: true, fullName: true },
  });
  return [
    ...accounts.map((a) => ({
      employeeId: a.employee.id,
      name: a.employee.fullName,
      role: a.employee.user?.role ?? null,
      balance: a.balance.toFixed(2),
      pendingCount: a.txs.length,
      pendingAmount: round2(sum(a.txs.map((t) => t.amount.toString()))).toFixed(2),
      lastSettledAt: a.settlements[0]?.createdAt.toISOString() ?? null,
    })),
    ...others.map((e) => ({
      employeeId: e.id,
      name: e.fullName,
      role: "SITE_ENGINEER" as string | null,
      balance: "0.00",
      pendingCount: 0,
      pendingAmount: "0.00",
      lastSettledAt: null as string | null,
    })),
  ].sort((x, y) => y.pendingCount - x.pendingCount || x.name.localeCompare(y.name, "ar"));
}

/** One employee's account sheet (accountant). */
export async function custodyAccountSheet(ctx: Ctx, employeeId: string) {
  assertCan(ctx, "custody.view");
  const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, fullName: true } });
  if (!emp) throw NotFound("الموظف");
  const acc = await db.custodyAccount.findUnique({ where: { employeeId }, select: { id: true, balance: true } });
  const { pending, history } = await accountTxs(acc?.id, 200);
  const settlements = acc
    ? await db.custodySettlement.findMany({
        where: { accountId: acc.id },
        orderBy: { createdAt: "desc" },
        take: 12,
        select: {
          id: true,
          createdAt: true,
          openingBalance: true,
          advances: true,
          spends: true,
          returns: true,
          closingBalance: true,
        },
      })
    : [];
  return {
    employee: emp,
    balance: acc?.balance.toFixed(2) ?? "0.00",
    pending,
    history,
    settlements: settlements.map((s) => ({
      id: s.id,
      at: s.createdAt.toISOString(),
      opening: s.openingBalance.toFixed(2),
      advances: s.advances.toFixed(2),
      spends: s.spends.toFixed(2),
      returns: s.returns.toFixed(2),
      closing: s.closingBalance.toFixed(2),
    })),
  };
}
