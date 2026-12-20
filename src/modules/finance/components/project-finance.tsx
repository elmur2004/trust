"use client";
import { FilePlus2, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { manualInvoiceAction, milestoneInvoiceAction, voidInvoiceAction } from "../actions";
import { ReasonDialog } from "./payments";

type Data = {
  position: { collected: string; spent: string; position: string };
  locked: boolean;
  milestones: {
    id: string;
    label: string;
    amount: string;
    dueDate: string | null;
    invoice: { id: string; number: string | null; status: string } | null;
  }[];
  invoices: {
    id: string;
    number: string | null;
    status: string;
    total: string;
    open: string;
    dueDate: string | null;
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
export function ProjectFinance({ projectId, data, canManage }: { projectId: string; data: Data; canManage: boolean }) {
  const t = useTranslations("projectFinance");
  const tp = useTranslations("positions");
  const ti = useTranslations("invoiceExtra");
  const ts = useTranslations("invoices");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [voiding, setVoiding] = useState<string | null>(null);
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
      </Card>
      <Card className="space-y-2 lg:col-span-2">
        <h2 className="font-display text-lg text-ink-900">{ti("milestones")}</h2>
        {data.milestones.length === 0 ? <p className="text-sm text-ink-500">{t("noMilestones")}</p> : null}
        <ul className="divide-y divide-ink-100">
          {data.milestones.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 text-ink-900">{m.label}</span>
              <MoneyText value={m.amount} />
              {m.invoice ? (
                <Link href={`/finance/invoices/${m.invoice.id}`} className="text-sm underline-offset-4 hover:underline">
                  <StatusChip tone={TONE[m.invoice.status] ?? "neutral"}>{m.invoice.number ?? ts("draft")}</StatusChip>
                </Link>
              ) : canManage ? (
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
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
      <Card className="space-y-2 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg text-ink-900">{t("invoices")}</h2>
          {canManage ? <ManualInvoiceButton projectId={projectId} /> : null}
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
              {canManage && i.status === "ISSUED" && Number(i.open) === Number(i.total) ? (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${ti("void")} ${i.number ?? ""}`}
                  onClick={() => setVoiding(i.id)}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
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
    </div>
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
          <DialogDescription>{t("created")}</DialogDescription>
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
