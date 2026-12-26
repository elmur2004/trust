/**
 * The order money is applied in when nobody chose a split (docs/plans/phase-7.md Q6): the invoice an active portal
 * lock shows, then oldest due first (due date, issue date, number). The payment service and the dialog's preview use
 * this one function, so what the accountant sees is what the server would do.
 */
type Ordered = { id: string; dueDate: Date | null; issueDate: Date | null; number: string | null };

export function allocationOrder<T extends Ordered>(rows: T[], lockShows: ReadonlySet<string | null>): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(lockShows.has(b.id)) - Number(lockShows.has(a.id)) ||
      (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity) ||
      (a.issueDate?.getTime() ?? 0) - (b.issueDate?.getTime() ?? 0) ||
      (a.number ?? "").localeCompare(b.number ?? ""),
  );
}
