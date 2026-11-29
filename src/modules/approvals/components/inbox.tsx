"use client";
import { Check, CornerUpLeft, X } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { decideAction } from "../actions";
import type { InboxItem } from "../repo";

/** Exception-first inbox (design system §7): one ApprovalCard per open request, newest last. */
export function ApprovalsInbox({ items }: { items: InboxItem[] }) {
  const t = useTranslations("approvals");
  const tc = useTranslations("common");
  const tr = useTranslations("roles");
  const locale = useLocale();
  const df = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  const { run, pending, error, setError } = useActionRunner();
  const [dlg, setDlg] = useState<{ item: InboxItem; decision: "REJECTED" | "RETURNED" } | null>(null);

  if (items.length === 0) return <EmptyState title={t("empty")} body={t("emptyBody")} />;
  return (
    <>
      <ul className="grid gap-4 lg:grid-cols-2">
        {items.map((i) => (
          <li key={i.id}>
            <Card className="flex h-full flex-col gap-3" data-testid="approval-card">
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip tone="warning">{t(`types.${i.subjectType}`)}</StatusChip>
                <span className="text-xs text-ink-500">{t("step", { role: tr(i.stepRole) })}</span>
              </div>
              <Link href={i.href} className="font-medium text-ink-900 hover:underline">
                {i.summary}
              </Link>
              <p className="text-sm text-ink-500">
                {i.requestedBy ? t("requestedBy", { name: i.requestedBy }) : null} ·{" "}
                <span className="tabular">{df.format(new Date(i.createdAt))}</span>
              </p>
              {i.amount ? (
                <p className="font-display text-xl text-ink-900">
                  <MoneyText value={i.amount} />
                </p>
              ) : null}
              {i.canDecide ? (
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <Button
                    loading={pending}
                    onClick={() =>
                      run(
                        () => decideAction({ requestId: i.id, decision: "APPROVED" }),
                        () => toast.success(t("approved")),
                      )
                    }
                  >
                    <Check aria-hidden />
                    {tc("approve")}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => (setError(null), setDlg({ item: i, decision: "RETURNED" }))}
                  >
                    <CornerUpLeft aria-hidden className="rtl:-scale-x-100" />
                    {t("return")}
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-danger-600"
                    onClick={() => (setError(null), setDlg({ item: i, decision: "REJECTED" }))}
                  >
                    <X aria-hidden />
                    {tc("reject")}
                  </Button>
                </div>
              ) : (
                <p className="mt-auto text-xs text-ink-400">{t("waiting")}</p>
              )}
            </Card>
          </li>
        ))}
      </ul>
      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg ? (
          <DialogContent closeLabel={tc("close")}>
            <DialogTitle>{dlg.decision === "RETURNED" ? t("return") : tc("reject")}</DialogTitle>
            <p className="mt-1 text-sm text-ink-500">{dlg.item.summary}</p>
            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const comment = String(new FormData(e.currentTarget).get("comment") ?? "");
                run(
                  () => decideAction({ requestId: dlg.item.id, decision: dlg.decision, comment }),
                  () => {
                    toast.success(t("decided"));
                    setDlg(null);
                  },
                  { inline: true },
                );
              }}
            >
              <Field id="a-comment" label={t("comment")}>
                <Textarea id="a-comment" name="comment" required minLength={3} autoFocus />
              </Field>
              <InlineError error={error} />
              <div className="flex justify-end">
                <Button type="submit" variant={dlg.decision === "REJECTED" ? "danger" : "primary"} loading={pending}>
                  {tc("confirm")}
                </Button>
              </div>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
