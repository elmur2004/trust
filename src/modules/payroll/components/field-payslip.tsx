"use client";
/** The employee's own payslip at 390 px: totals, lines, and a dispute per line while the window is open (outbox). */
import { MessageSquareWarning } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { fieldDb, type OutboxItem } from "@/field/outbox/db";
import { enqueue, flush, watchOutbox } from "@/field/outbox/outbox";
import { useActionRunner } from "@/lib/actions/use-action";
import { cairoDmy, dmy } from "@/lib/time";
import { openDisputeAction } from "../actions";
import type { OwnPayslipDTO } from "../repo";

export function FieldPayslip({ p, office }: { p: OwnPayslipDTO; office?: boolean }) {
  const t = useTranslations("fieldPayslip");
  const tc = useTranslations("common");
  const router = useRouter();
  const [line, setLine] = useState<OwnPayslipDTO["lines"][number] | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const te = useTranslations("errors");
  const [queued, setQueued] = useState<OutboxItem[]>([]);
  // the office app has no outbox runtime: it sends at once, with the same idempotency key per sheet
  const action = useActionRunner();
  const [cmid, setCmid] = useState("");
  const disputeOf = (lineId: string) => p.disputes.filter((d) => d.lineId === lineId).at(-1);
  const queuedFor = (lineId: string) => queued.find((q) => q.body.payslipLineId === lineId);

  // disputes still in the outbox keep their line marked (no second dispute while one waits for the signal)
  useEffect(() => {
    if (office) return;
    return watchOutbox((items) => setQueued(items.filter((i) => i.url === "/api/v1/field/payroll/disputes")));
  }, [office]);

  const send = async () => {
    if (!line) return;
    if (reason.trim().length < 3) return setError(t("disputeReasonShort"));
    if (office)
      return action.run(
        () => openDisputeAction({ payslipLineId: line.id, reason: reason.trim(), clientMutationId: cmid }),
        () => (toast.success(t("sent")), setLine(null), setReason(""), router.refresh()),
        { inline: true },
      );
    setBusy(true);
    const id = crypto.randomUUID();
    try {
      await enqueue({
        url: "/api/v1/field/payroll/disputes",
        body: {
          payslipLineId: line.id,
          reason: reason.trim(),
          clientMutationId: id,
          capturedAt: new Date().toISOString(),
        },
        label: t("disputeTitle", { label: line.label }),
      });
      await flush();
      // still in the outbox: refused by the server (failed) or waiting for the signal
      const left = await fieldDb().outbox.get(id);
      if (left?.status === "failed") {
        const code = left.error?.code ?? "INTERNAL";
        setError(te.has(code) ? te(code) : te("INTERNAL"));
        await fieldDb().outbox.delete(id); // nothing to retry: the window or the line rules said no
        return;
      }
      toast.success(left ? t("queued") : t("sent"));
      setLine(null);
      setReason("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="bg-ink-950 text-cream">
        <p className="text-sm text-gold-200">{t("net")}</p>
        <p className="font-display text-[min(1.875rem,8.5vw)]">
          <MoneyText value={p.net} />
        </p>
        <p className="mt-2 text-sm text-gold-200">
          {t("earnings")}: <MoneyText value={p.earnings} /> · {t("deductions")}: <MoneyText value={p.deductions} />
        </p>
      </Card>
      <p className="text-sm text-ink-700" role="status">
        {p.canDispute && p.windowEndsAt ? t("windowUntil", { date: cairoDmy(p.windowEndsAt) }) : t("closed")}
      </p>
      {p.payoutDate ? (
        <p className="text-sm text-ink-700">
          {t(p.status === "PAID" ? "payoutDone" : "payoutPlanned", { date: dmy(p.payoutDate) })}
        </p>
      ) : null}
      {p.notDeducted.map((x) => (
        <p key={x.workDate} className="rounded-card bg-gold-50 p-3 text-sm text-ink-900">
          {t(`notDeducted.${x.reason}`, { date: dmy(x.workDate) })}
        </p>
      ))}
      {(["EARNING", "DEDUCTION"] as const).map((k) => (
        <Card key={k} className="space-y-1 p-0 md:p-0">
          <h2 className="px-4 pt-4 font-display text-lg text-ink-900">
            {k === "EARNING" ? t("earnings") : t("deductions")}
          </h2>
          <ul className="divide-y divide-ink-100">
            {p.lines
              .filter((l) => l.kind === k)
              .map((l) => {
                const d = disputeOf(l.id);
                return (
                  <li key={l.id} className="space-y-2 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <p className="min-w-0 flex-1 text-ink-900">{l.label}</p>
                      <MoneyText value={l.amount} className={k === "DEDUCTION" ? "text-danger-600" : ""} />
                    </div>
                    {d ? (
                      <div className="rounded-2xl bg-ink-100 p-3 text-sm">
                        <p className="text-ink-700">{d.reason}</p>
                        {d.reply ? (
                          <p className="mt-1 text-ink-900">
                            {t("reply")}: {d.reply}
                          </p>
                        ) : (
                          <StatusChip tone="warning">{t("pending")}</StatusChip>
                        )}
                      </div>
                    ) : null}
                    {queuedFor(l.id) ? <StatusChip tone="neutral">{t("queuedChip")}</StatusChip> : null}
                    {p.canDispute && !queuedFor(l.id) && (!d || d.status === "REJECTED") ? (
                      <Button
                        variant="ghost"
                        className="min-h-11"
                        onClick={() => {
                          setError(null);
                          action.setError(null);
                          setCmid(crypto.randomUUID());
                          setLine(l);
                        }}
                      >
                        <MessageSquareWarning aria-hidden />
                        {t("dispute")}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        </Card>
      ))}
      <Sheet open={!!line} onOpenChange={(o) => (o ? null : setLine(null))}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{line ? t("disputeTitle", { label: line.label }) : t("dispute")}</SheetTitle>
            <SheetDescription>{t("disputeReason")}</SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4">
            <Field id="dsp-reason" label={t("disputeReason")}>
              <Textarea
                id="dsp-reason"
                rows={4}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <InlineError error={error ?? action.error} />
          </SheetBody>
          <SheetFooter>
            <Button size="lg" className="h-14 w-full text-base" loading={busy || action.pending} onClick={send}>
              {t("send")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
