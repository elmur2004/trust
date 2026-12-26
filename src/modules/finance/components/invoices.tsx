"use client";
import { Ban, MessageCircle, Trash2, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { todayCairo } from "@/lib/time";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { MoreMenu } from "@/components/trust/more-menu";
import { EmptyState } from "@/components/trust/empty-state";
import { HeroKpiCard } from "@/components/trust/kpi-card";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { PdfButton } from "@/components/trust/pdf-open";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import {
  applyCreditAction,
  deleteDraftInvoiceAction,
  issueInvoiceAction,
  requestPaymentAction,
  voidInvoiceAction,
} from "../actions";
import { ReasonDialog } from "./payments";
import { ReinvoiceButton } from "./reinvoice";
import { ReceiptLink } from "./receipt";
import type { InvoiceDto } from "../repo";

const TONE = { DRAFT: "neutral", ISSUED: "warning", PARTIALLY_PAID: "info", PAID: "success", VOID: "danger" } as const;

export function InvoiceStatusChip({ status }: { status: string }) {
  const t = useTranslations("invoices.status");
  return (
    <StatusChip tone={TONE[status as keyof typeof TONE] ?? "neutral"}>{t.has(status) ? t(status) : status}</StatusChip>
  );
}

type Row = {
  id: string;
  number: string | null;
  status: string;
  total: string;
  paidAmount: string;
  issueDate: string | null;
  dueDate: string | null;
  client: { id: string; name: string };
  quotation: { id: string; number: string } | null;
};

/** Issued, not fully paid, and past its due date (Cairo today). */
const isOverdue = (i: { status: string; dueDate: string | null }) =>
  (i.status === "ISSUED" || i.status === "PARTIALLY_PAID") && i.dueDate !== null && i.dueDate < todayCairo();

/** "Overdue" already says the invoice was issued; money that has arrived (partly paid) is never hidden by it. */
function InvoiceState({ inv }: { inv: { status: string; dueDate: string | null } }) {
  const t = useTranslations("invoices");
  if (!isOverdue(inv)) return <InvoiceStatusChip status={inv.status} />;
  return (
    <span className="inline-flex flex-wrap gap-1 max-md:justify-end">
      <StatusChip tone="danger">{t("overdue")}</StatusChip>
      {inv.status === "PARTIALLY_PAID" ? <InvoiceStatusChip status={inv.status} /> : null}
    </span>
  );
}

export function InvoicesList({
  page,
  pageNo,
}: {
  page: { rows: Row[]; total: number; pageSize: number };
  pageNo: number;
}) {
  const t = useTranslations("invoices");
  const tc = useTranslations("common");
  return (
    <>
      <FilterBar>
        <SelectFilter
          param="status"
          label={t("statusLabel")}
          allLabel={t("allStatuses")}
          options={(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "VOID"] as const).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
      </FilterBar>
      <Card className="overflow-clip p-0 md:p-0">
        {page.rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("empty")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("number")}</Th>
                <Th>{t("client")}</Th>
                <Th>{t("statusLabel")}</Th>
                <Th numeric>{t("total")}</Th>
                <Th>{t("dueDate")}</Th>
              </tr>
            </THead>
            <TBody>
              {page.rows.map((i) => (
                <Tr key={i.id}>
                  <Td lead>
                    <RowLink href={`/finance/invoices/${i.id}`}>
                      {i.number ? <bdi dir="ltr">{i.number}</bdi> : t("draft")}
                    </RowLink>
                    {i.quotation ? (
                      <span className="block text-xs text-ink-500">
                        <bdi dir="ltr">{i.quotation.number}</bdi>
                      </span>
                    ) : null}
                  </Td>
                  <Td label={t("client")}>{i.client.name}</Td>
                  <Td side>
                    <InvoiceState inv={i} />
                  </Td>
                  <Td numeric label={t("total")}>
                    <MoneyText value={i.total} />
                  </Td>
                  <Td className={isOverdue(i) ? "text-danger-600" : "text-ink-500"} label={t("dueDate")}>
                    <DateText value={i.dueDate} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <Pager
          page={pageNo}
          total={page.total}
          pageSize={page.pageSize}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </Card>
    </>
  );
}

export function InvoiceDetail({ inv, canManage }: { inv: InvoiceDto; canManage: boolean }) {
  const t = useTranslations("invoices");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const tp = useTranslations("payments");
  const ti = useTranslations("invoiceExtra");
  const [voiding, setVoiding] = useState(false);
  const today = todayCairo();
  const overdue = isOverdue(inv);
  const open = inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID";
  const issued = inv.status !== "DRAFT" && inv.status !== "VOID";
  // the same rules as the service: nothing paid on it and no lock showing it
  const voidable = canManage && issued && inv.paidAmount === "0.00" && !inv.locksPortal;
  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-ink-500">
            <Link href="/finance/invoices" className="tap-area hover:underline">
              {t("title")}
            </Link>
          </p>
          <h1 className="mt-1 font-display text-2xl text-ink-900">
            {inv.number ? <bdi dir="ltr">{inv.number}</bdi> : t("draft")}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
            <InvoiceState inv={inv} />
            <Link href={`/clients/${inv.client.id}`} className="tap-area hover:underline">
              {inv.client.name}
            </Link>
            {inv.quotation ? (
              <Link href={`/quotations/${inv.quotation.id}`} className="tap-area hover:underline">
                · <bdi dir="ltr">{inv.quotation.number}</bdi>
              </Link>
            ) : null}
            {inv.issueDate ? (
              <>
                · <DateText value={inv.issueDate} />
              </>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <PdfButton url={`/api/pdf/invoice/${inv.id}`} label={t("pdf")} />
          {canManage && inv.canReinvoice && inv.quotation ? <ReinvoiceButton quotationId={inv.quotation.id} /> : null}
          {voidable ? (
            <MoreMenu
              items={[{ label: ti("void"), icon: <Ban aria-hidden />, danger: true, onSelect: () => setVoiding(true) }]}
            />
          ) : null}
          {inv.status === "DRAFT" && canManage ? (
            <MoreMenu
              items={[
                {
                  label: t("deleteDraft"),
                  icon: <Trash2 aria-hidden />,
                  danger: true,
                  onSelect: async () => {
                    const ok = await ask({
                      title: t("deleteDraftConfirm"),
                      body: t("deleteDraftConfirmBody", { client: inv.client.name }),
                      action: t("deleteDraft"),
                      danger: true,
                    });
                    if (ok)
                      run(
                        () => deleteDraftInvoiceAction({ invoiceId: inv.id }),
                        () => router.push("/finance/invoices"),
                      );
                  },
                },
              ]}
            />
          ) : null}
          {confirmDialog}
          {voiding ? (
            <ReasonDialog
              title={ti("void")}
              label={ti("voidReason")}
              done={ti("voided")}
              onClose={() => setVoiding(false)}
              onSubmit={(reason) => voidInvoiceAction({ invoiceId: inv.id, reason })}
            />
          ) : null}
        </div>
      </header>
      {inv.status === "VOID" && inv.voidReason ? (
        <p role="note" className="mb-4 rounded-card bg-surface p-4 text-sm text-danger-600 shadow-card">
          {ti("voidReason")}: {inv.voidReason}
        </p>
      ) : null}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-6">
        <div className="min-w-0 space-y-4">
          <Card className="overflow-clip p-0 md:p-0">
            <Table stack caption={t("lines")}>
              <THead>
                <tr>
                  <Th>{t("description")}</Th>
                  <Th numeric>{t("qty")}</Th>
                  <Th numeric>{t("unitPrice")}</Th>
                  <Th numeric>{t("total")}</Th>
                </tr>
              </THead>
              <TBody>
                {inv.lines.map((l) => (
                  <Tr key={l.id}>
                    <Td lead>{l.description}</Td>
                    <Td numeric label={t("qty")}>
                      <QtyText value={l.qty} />
                    </Td>
                    <Td numeric label={t("unitPrice")}>
                      <MoneyText value={l.unitPrice} currency={false} />
                    </Td>
                    <Td numeric label={t("total")}>
                      <MoneyText value={l.lineTotal} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
          {inv.status === "DRAFT" ? null : (
            <Card className="space-y-2">
              <h2 className="font-display text-lg text-ink-900">{t("payments")}</h2>
              {inv.payments.length === 0 ? <p className="text-sm text-ink-500">{t("noPayments")}</p> : null}
              <ul className="divide-y divide-ink-100">
                {inv.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="text-ink-900">
                        <DateText value={p.receivedAt} /> · {tp(`methods.${p.method}`)}
                        {p.reference ? (
                          <>
                            {" · "}
                            <bdi dir="ltr">{p.reference}</bdi>
                          </>
                        ) : null}
                      </p>
                      {p.voided ? (
                        <p className="text-xs text-danger-600">
                          {tp("voided")}
                          {p.voidReason ? ` — ${p.voidReason}` : ""}
                        </p>
                      ) : null}
                    </div>
                    {p.receipt ? <ReceiptLink receipt={p.receipt} /> : null}
                    <MoneyText value={p.amount} className={p.voided ? "line-through opacity-60" : ""} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <aside className="space-y-4">
          <HeroKpiCard
            label={t("total")}
            value={<MoneyText value={inv.total} />}
            body={
              inv.discount !== "0.00" ? (
                <>
                  {t("discount")}: <MoneyText value={inv.discount} />
                </>
              ) : undefined
            }
          />
          {inv.status === "DRAFT" || inv.status === "VOID" ? null : (
            <Card className="space-y-2 text-sm">
              <p className="flex flex-wrap justify-between gap-2">
                <span className="text-ink-700">{t("paid")}</span>
                <MoneyText value={inv.paidAmount} />
              </p>
              <p className="flex flex-wrap justify-between gap-2 font-medium text-ink-900">
                <span>{t("open")}</span>
                <MoneyText value={inv.open} />
              </p>
              {inv.dueDate ? (
                <p className={`flex flex-wrap justify-between gap-2 ${overdue ? "text-danger-600" : "text-ink-500"}`}>
                  <span>{t("dueDate")}</span>
                  <DateText value={inv.dueDate} />
                </p>
              ) : null}
              {canManage && open && inv.credit !== "0.00" ? (
                <div className="space-y-2 border-t border-ink-200 pt-2">
                  <p className="text-ink-700">
                    {t("clientCredit")} <MoneyText value={inv.credit} />
                  </p>
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => applyCreditAction({ invoiceId: inv.id }),
                        () => (toast.success(tp("allocatedDone")), router.refresh()),
                      )
                    }
                  >
                    <Wallet aria-hidden />
                    {t("useCredit")}
                  </Button>
                </div>
              ) : null}
              {canManage && inv.canRequest ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-full"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => requestPaymentAction({ invoiceId: inv.id }),
                      () => (toast.success(t("requestSent")), router.refresh()),
                    )
                  }
                >
                  <MessageCircle aria-hidden />
                  {t("requestPayment")}
                </Button>
              ) : null}
              {canManage && open && inv.project && inv.requestedToday ? (
                <p className="text-ink-500">{t("requestedToday")}</p>
              ) : null}
              {canManage && open && inv.portalClosed ? <p className="text-ink-500">{t("portalClosed")}</p> : null}
              {canManage && !voidable ? (
                <p className="text-xs text-ink-500">{inv.locksPortal ? t("voidLocked") : t("voidPaid")}</p>
              ) : null}
            </Card>
          )}
          {inv.status === "DRAFT" && canManage ? (
            <Card>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  run(
                    () =>
                      issueInvoiceAction({
                        invoiceId: inv.id,
                        issueDate: String(f.get("issueDate") || today),
                        dueDate: String(f.get("dueDate") || "") || null,
                      }),
                    (r) => toast.success(t("issued", { number: r.number })),
                    { inline: true },
                  );
                }}
              >
                <Field id="i-issue" label={t("issueDate")}>
                  <DateInput id="i-issue" name="issueDate" defaultValue={today} />
                </Field>
                <Field id="i-due" label={t("dueDate")} hint={t("dueHint")}>
                  <DateInput id="i-due" name="dueDate" />
                </Field>
                <InlineError error={error} />
                <Button type="submit" className="w-full" loading={pending}>
                  {t("issue")}
                </Button>
              </form>
            </Card>
          ) : null}
          {inv.billTo ? (
            <Card className="text-sm">
              <p className="text-ink-500">{t("billTo")}</p>
              <p className="font-medium text-ink-900">{inv.billTo.name}</p>
              {inv.billTo.phone ? <bdi dir="ltr">{inv.billTo.phone}</bdi> : null}
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}
