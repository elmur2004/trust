"use client";
import { FilePlus2, Lock, Pencil, Plus, Trash2, Unlock, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import {
  deleteMilestoneAction,
  manualInvoiceAction,
  milestoneInvoiceAction,
  saveMilestoneAction,
  unlockPortalAction,
  voidInvoiceAction,
} from "../actions";
import { LockDialog } from "./locks";
import { ReasonDialog } from "./payments";
import { PositionTrend, type TrendPoint } from "./position-trend";

type Milestone = Data["milestones"][number];

type Data = {
  name: string;
  code: string;
  cancelled: boolean;
  position: { collected: string; spent: string; position: string };
  trend: TrendPoint[];
  locked: boolean;
  contract: string | null;
  planTotal: string;
  planDiff: string | null;
  milestones: {
    id: string;
    label: string;
    amount: string;
    dueDate: string | null;
    invoice: { id: string; number: string | null; status: string } | null;
    hasHistory: boolean;
  }[];
  invoices: {
    id: string;
    number: string | null;
    status: string;
    total: string;
    open: string;
    dueDate: string | null;
    /** A portal lock names this invoice: it can't be voided until the lock is released. */
    locksPortal: boolean;
  }[];
};

const TONE: Record<string, "neutral" | "warning" | "info" | "success"> = {
  DRAFT: "neutral",
  ISSUED: "warning",
  PARTIALLY_PAID: "info",
  PAID: "success",
  VOID: "neutral",
};

/** The project's المالية tab: cash position, milestones → invoices, the invoices themselves. */
export function ProjectFinance({
  projectId,
  data,
  canManage,
  canLock,
}: {
  projectId: string;
  data: Data;
  canManage: boolean;
  canLock: boolean;
}) {
  const t = useTranslations("projectFinance");
  const tp = useTranslations("positions");
  const ti = useTranslations("invoiceExtra");
  const ts = useTranslations("invoices");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [voiding, setVoiding] = useState<string | null>(null);
  const [editing, setEditing] = useState<Milestone | "new" | null>(null);
  const [locking, setLocking] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [ask, confirmDialog] = useConfirm();
  // a cancelled project is not invoiced, planned or locked
  const manage = canManage && !data.cancelled;
  const openInvoices = data.invoices.filter((i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID");
  const tl = useTranslations("locks");
  const negative = Number(data.position.position) < 0;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="space-y-2">
        <h2 className="font-display text-lg text-ink-900">{t("position")}</h2>
        <p className="flex flex-wrap justify-between gap-x-2 text-sm">
          <span className="text-ink-700">{tp("collected")}</span>
          <MoneyText value={data.position.collected} />
        </p>
        <p className="flex flex-wrap justify-between gap-x-2 text-sm">
          <span className="text-ink-700">{tp("spent")}</span>
          <MoneyText value={data.position.spent} />
        </p>
        <p
          className={`flex flex-wrap justify-between gap-x-2 border-t border-ink-200 pt-2 font-display text-lg ${negative ? "text-danger-600" : "text-ink-900"}`}
        >
          <span>{tp("position")}</span>
          <MoneyText value={data.position.position} />
        </p>
        {data.locked ? <StatusChip tone="danger">{tp("locked")}</StatusChip> : null}
        {canLock && !data.cancelled ? (
          data.locked ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setUnlocking(true)}>
                <Unlock aria-hidden />
                {tl("unlock")}
              </Button>
              <Link href="/finance/locks" className="tap-area text-sm underline-offset-4 hover:underline">
                {tl("title")}
              </Link>
            </div>
          ) : openInvoices.length ? (
            <Button size="sm" variant="tonal" onClick={() => setLocking(true)}>
              <Lock aria-hidden />
              {tl("lock")}
            </Button>
          ) : (
            <p className="text-xs text-ink-500">{t("lockNeedsInvoice")}</p>
          )
        ) : null}
        {data.cancelled ? <p className="text-sm text-ink-500">{t("cancelled")}</p> : null}
      </Card>
      <Card className="space-y-2 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg text-ink-900">{ti("milestones")}</h2>
          {manage ? (
            <Button size="sm" variant="secondary" onClick={() => setEditing("new")}>
              <Plus aria-hidden />
              {t("addMilestone")}
            </Button>
          ) : null}
        </div>
        {data.milestones.length === 0 ? <p className="text-sm text-ink-500">{t("noMilestones")}</p> : null}
        <ul className="divide-y divide-ink-100">
          {data.milestones.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 text-ink-900">
                {m.label}
                {m.dueDate ? (
                  <span className="block text-xs text-ink-500">
                    {ts("dueDate")}: <DateText value={m.dueDate} />
                  </span>
                ) : null}
              </span>
              <MoneyText value={m.amount} />
              {m.invoice ? (
                <Link href={`/finance/invoices/${m.invoice.id}`} className="tap-area text-sm">
                  <StatusChip tone={TONE[m.invoice.status] ?? "neutral"}>{m.invoice.number ?? ts("draft")}</StatusChip>
                </Link>
              ) : manage ? (
                <span className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => milestoneInvoiceAction({ milestoneId: m.id }),
                        (r) => (toast.success(ti("created")), router.push(`/finance/invoices/${r.invoiceId}`)),
                      )
                    }
                  >
                    <FilePlus2 aria-hidden />
                    {ti("fromMilestone")}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`${t("editMilestone")} — ${m.label}`}
                    onClick={() => setEditing(m)}
                  >
                    <Pencil aria-hidden />
                  </Button>
                  {m.hasHistory ? null : (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t("deleteMilestone")} — ${m.label}`}
                      disabled={pending}
                      onClick={async () => {
                        const ok = await ask({
                          title: t("deleteMilestone"),
                          body: m.label,
                          action: t("deleteMilestone"),
                          danger: true,
                        });
                        if (ok)
                          run(
                            () => deleteMilestoneAction({ milestoneId: m.id }),
                            () => (toast.success(t("milestoneDeleted")), router.refresh()),
                          );
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {data.milestones.length ? (
          <p className="border-t border-ink-200 pt-2 text-sm text-ink-700">
            {t("planTotal")} <MoneyText value={data.planTotal} />
            {data.contract ? (
              <>
                {" · "}
                {t("contract")} <MoneyText value={data.contract} />
                {data.planDiff && data.planDiff !== "0.00" ? (
                  <span className="block text-warning-700">
                    {data.planDiff.startsWith("-") ? t("planUnder") : t("planOver")}{" "}
                    <MoneyText value={data.planDiff.replace("-", "")} />
                  </span>
                ) : (
                  <span className="block text-success-600">{t("planMatches")}</span>
                )}
              </>
            ) : (
              <span className="block text-ink-500">{t("noContract")}</span>
            )}
          </p>
        ) : null}
      </Card>
      <Card className="lg:col-span-3">
        <PositionTrend data={data.trend} />
      </Card>
      <Card className="space-y-2 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg text-ink-900">{t("invoices")}</h2>
          {manage ? <ManualInvoiceButton projectId={projectId} /> : null}
        </div>
        {data.invoices.length === 0 ? <p className="text-sm text-ink-500">{t("noInvoices")}</p> : null}
        <ul className="divide-y divide-ink-100">
          {data.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 py-2">
              <Link
                href={`/finance/invoices/${i.id}`}
                className="min-w-0 flex-1 font-medium text-ink-900 hover:underline"
              >
                <bdi dir="ltr">{i.number ?? ts("draft")}</bdi>
              </Link>
              <span className="text-sm text-ink-700">
                {ti("open")}: <MoneyText value={i.open} />
              </span>
              <StatusChip tone={TONE[i.status] ?? "neutral"}>
                {ts.has(`status.${i.status}`) ? ts(`status.${i.status}`) : i.status}
              </StatusChip>
              {canManage && i.status === "ISSUED" && Number(i.open) === Number(i.total) && !i.locksPortal ? (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${ti("void")} ${i.number ?? ""}`}
                  onClick={() => setVoiding(i.id)}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
              {canManage && i.locksPortal ? <p className="w-full text-xs text-ink-500">{ts("voidLocked")}</p> : null}
            </li>
          ))}
        </ul>
      </Card>
      {voiding ? (
        <ReasonDialog
          title={ti("void")}
          label={ti("voidReason")}
          onClose={() => setVoiding(null)}
          onSubmit={(reason) => voidInvoiceAction({ invoiceId: voiding, reason })}
        />
      ) : null}
      {editing ? (
        <MilestoneDialog
          projectId={projectId}
          milestone={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {locking ? (
        <LockDialog
          project={{ id: projectId, name: data.name }}
          invoices={openInvoices}
          onClose={() => setLocking(false)}
        />
      ) : null}
      {unlocking ? (
        <ReasonDialog
          title={tl("unlock")}
          label={tl("unlockReason")}
          done={tl("unlocked")}
          tone="primary"
          onClose={() => setUnlocking(false)}
          onSubmit={(reason) => unlockPortalAction({ projectId, reason })}
        />
      ) : null}
      {confirmDialog}
    </div>
  );
}

function MilestoneDialog({
  projectId,
  milestone,
  onClose,
}: {
  projectId: string;
  milestone: Milestone | null;
  onClose: () => void;
}) {
  const t = useTranslations("projectFinance");
  const ts = useTranslations("invoices");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState({
    label: milestone?.label ?? "",
    amount: milestone?.amount ?? "",
    dueDate: milestone?.dueDate ?? "",
  });
  const title = milestone ? t("editMilestone") : t("addMilestone");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t("milestoneHint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                saveMilestoneAction({
                  projectId,
                  milestoneId: milestone?.id ?? null,
                  label: f.label,
                  amount: normalizeNumberInput(f.amount),
                  dueDate: f.dueDate || null,
                }),
              () => (toast.success(t("milestoneSaved")), onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          <Field id="ms-label" label={t("milestoneLabel")}>
            <Input
              id="ms-label"
              required
              minLength={2}
              maxLength={120}
              value={f.label}
              onChange={(e) => setF({ ...f, label: e.target.value })}
            />
          </Field>
          <Field id="ms-amount" label={t("milestoneAmount")}>
            <Input
              id="ms-amount"
              inputMode="decimal"
              dir="ltr"
              required
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </Field>
          <Field id="ms-due" label={ts("dueDate")}>
            <DateInput id="ms-due" value={f.dueDate} onValueChange={(v) => setF({ ...f, dueDate: v })} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManualInvoiceButton({ projectId }: { projectId: string }) {
  const t = useTranslations("invoiceExtra");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, error } = useActionRunner();
  const [lines, setLines] = useState([{ description: "", qty: "1", unitPrice: "" }]);
  const set = (k: number, patch: Partial<(typeof lines)[number]>) =>
    setLines((xs) => xs.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        {t("manual")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="max-w-xl">
          <DialogTitle>{t("manual")}</DialogTitle>
          <DialogDescription>{t("willBeDraft")}</DialogDescription>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  manualInvoiceAction({
                    projectId,
                    lines: lines.map((l) => ({
                      description: l.description,
                      qty: normalizeNumberInput(l.qty),
                      unitPrice: normalizeNumberInput(l.unitPrice),
                    })),
                  }),
                (r) => (toast.success(t("created")), setOpen(false), router.push(`/finance/invoices/${r.invoiceId}`)),
                { inline: true },
              );
            }}
          >
            {lines.map((l, k) => (
              <div key={k} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_5rem_7rem_auto]">
                <Field id={`ml-d-${k}`} label={t("description")} className="col-span-2 sm:col-span-1">
                  <Input
                    id={`ml-d-${k}`}
                    required
                    maxLength={300}
                    value={l.description}
                    onChange={(e) => set(k, { description: e.target.value })}
                  />
                </Field>
                <Field id={`ml-q-${k}`} label={t("qty")}>
                  <Input
                    id={`ml-q-${k}`}
                    inputMode="decimal"
                    dir="ltr"
                    required
                    value={l.qty}
                    onChange={(e) => set(k, { qty: e.target.value })}
                  />
                </Field>
                <Field id={`ml-p-${k}`} label={t("unitPrice")}>
                  <Input
                    id={`ml-p-${k}`}
                    inputMode="decimal"
                    dir="ltr"
                    required
                    value={l.unitPrice}
                    onChange={(e) => set(k, { unitPrice: e.target.value })}
                  />
                </Field>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={tc("remove")}
                  disabled={lines.length === 1}
                  onClick={() => setLines((xs) => xs.filter((_, j) => j !== k))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setLines((xs) => [...xs, { description: "", qty: "1", unitPrice: "" }])}
            >
              <Plus aria-hidden />
              {t("addLine")}
            </Button>
            <InlineError error={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                {tc("save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
