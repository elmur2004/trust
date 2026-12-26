"use client";
import { Check, CornerUpLeft, X } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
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

/** How long it has waited, in words: hours on the first day, then days. */
export function Waiting({ hours }: { hours: number }) {
  const t = useTranslations("approvals");
  return (
    <span className={hours >= 48 ? "text-xs font-medium text-warning-700" : "text-xs text-ink-500"}>
      {hours < 1
        ? t("waitingNow")
        : hours < 24
          ? t("waitingHours", { n: hours })
          : t("waitingDays", { n: Math.floor(hours / 24) })}
    </span>
  );
}

/** What each button does to this kind of request, said before anything is pressed. */
const effectsOf = (i: InboxItem): { decision: "approve" | "return" | "reject"; when: string }[] => [
  { decision: "approve", when: "effectApprove" },
  ...(i.canReturn ? [{ decision: "return" as const, when: "effectReturn" }] : []),
  { decision: "reject", when: "effectReject" },
];

/** Exception-first inbox (design system §7): one ApprovalCard per open request, the longest waiting first. */
export function ApprovalsInbox({ items }: { items: InboxItem[] }) {
  const t = useTranslations("approvals");
  const tc = useTranslations("common");
  const { run, pending, error, setError } = useActionRunner();
  const [dlg, setDlg] = useState<{ item: InboxItem; decision: "REJECTED" | "RETURNED" } | null>(null);

  if (items.length === 0) return <EmptyState title={t("empty")} body={t("emptyBody")} />;
  const effect = (i: InboxItem, decision: "approve" | "return" | "reject") =>
    t.has(`effects.${i.subjectType}.${decision}`) ? t(`effects.${i.subjectType}.${decision}`) : null;
  return (
    <>
      <ul className="grid gap-3 md:gap-4 lg:grid-cols-2">
        {items.map((i) => (
          <li key={i.id}>
            <Card className="flex h-full flex-col gap-3" data-testid="approval-card">
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip tone="warning">{t(`types.${i.subjectType}`)}</StatusChip>
                {i.projectName ? <span className="text-xs text-ink-700">{i.projectName}</span> : null}
                <span className="ms-auto">
                  <Waiting hours={i.waitingHours} />
                </span>
              </div>
              <Link href={i.href} className="font-medium text-ink-900 hover:underline">
                {i.summary}
              </Link>
              <p className="text-sm text-ink-500">
                {i.requestedBy ? <>{t("requestedBy", { name: i.requestedBy })} · </> : null}
                <DateText value={i.createdAt} time />
              </p>
              {i.amount ? (
                <p className="font-display text-[min(1.25rem,6vw)] leading-7 text-ink-900">
                  <MoneyText value={i.amount} />
                </p>
              ) : null}
              {i.photoIds.length ? (
                <ul className="flex flex-wrap gap-2">
                  {i.photoIds.map((id, n) => (
                    <li key={id}>
                      <a href={`/api/media/${id}`} target="_blank" rel="noreferrer" className="block rounded-xl">
                        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                        <img
                          src={`/api/media/${id}?thumb=1`}
                          alt={
                            i.photoIds.length === 1
                              ? t("photoOf", { subject: i.summary })
                              : t("photoN", { n: n + 1, subject: i.summary })
                          }
                          loading="lazy"
                          className="size-24 rounded-xl object-cover"
                        />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              {i.noPhotoReason ? (
                <p className="text-sm text-warning-700">{t("noPhoto", { reason: i.noPhotoReason })}</p>
              ) : null}
              <dl className="space-y-1 rounded-xl bg-surface-2 p-3 text-xs leading-5">
                {effectsOf(i).map(({ decision, when }) => (
                  <div key={decision} className="flex flex-wrap gap-x-1">
                    <dt className="font-medium text-ink-900">{t(when)}</dt>
                    <dd className="text-ink-700">{effect(i, decision)}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <Button
                  variant="tonal"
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
                {i.canReturn ? (
                  <Button
                    variant="secondary"
                    onClick={() => (setError(null), setDlg({ item: i, decision: "RETURNED" }))}
                  >
                    <CornerUpLeft aria-hidden className="rtl:-scale-x-100" />
                    {t("return")}
                  </Button>
                ) : null}
                <Button
                  variant="quiet-danger"
                  className="ms-auto"
                  onClick={() => (setError(null), setDlg({ item: i, decision: "REJECTED" }))}
                >
                  <X aria-hidden />
                  {tc("reject")}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg ? (
          <DialogContent closeLabel={tc("close")}>
            <DialogTitle>{dlg.decision === "RETURNED" ? t("return") : tc("reject")}</DialogTitle>
            <p className="mt-1 text-sm text-ink-500">{dlg.item.summary}</p>
            <p className="mt-2 text-sm text-ink-900">
              {t(dlg.decision === "RETURNED" ? "effectReturn" : "effectReject")}{" "}
              {effect(dlg.item, dlg.decision === "RETURNED" ? "return" : "reject")}
            </p>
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
                  {dlg.decision === "RETURNED" ? t("return") : tc("reject")}
                </Button>
              </div>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
