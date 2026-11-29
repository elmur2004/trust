"use client";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { HeroKpiCard } from "@/components/trust/kpi-card";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { PdfButton } from "@/components/trust/pdf-open";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SelectFilter } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { deleteDraftInvoiceAction, issueInvoiceAction } from "../actions";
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
      <div className="mb-4 flex flex-wrap gap-2">
        <SelectFilter
          param="status"
          label={t("statusLabel")}
          allLabel={t("allStatuses")}
          options={(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "VOID"] as const).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
      </div>
      <Card className="overflow-hidden p-0 md:p-0">
        {page.rows.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table caption={t("title")}>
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
                  <Td>
                    <Link href={`/finance/invoices/${i.id}`} className="font-medium text-ink-900 hover:underline">
                      {i.number ? <bdi dir="ltr">{i.number}</bdi> : t("draft")}
                    </Link>
                    {i.quotation ? (
                      <span className="block text-xs text-ink-500">
                        <bdi dir="ltr">{i.quotation.number}</bdi>
                      </span>
                    ) : null}
                  </Td>
                  <Td>{i.client.name}</Td>
                  <Td>
                    <InvoiceStatusChip status={i.status} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={i.total} />
                  </Td>
                  <Td className="text-ink-500 tabular">{i.dueDate ?? "—"}</Td>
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
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-ink-500">
            <Link href="/finance/invoices" className="hover:underline">
              {t("title")}
            </Link>
          </p>
          <h1 className="mt-1 font-display text-2xl text-ink-900">
            {inv.number ? <bdi dir="ltr">{inv.number}</bdi> : t("draft")}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
            <InvoiceStatusChip status={inv.status} />
            <Link href={`/clients/${inv.client.id}`} className="hover:underline">
              {inv.client.name}
            </Link>
            {inv.quotation ? (
              <Link href={`/quotations/${inv.quotation.id}`} className="hover:underline">
                · <bdi dir="ltr">{inv.quotation.number}</bdi>
              </Link>
            ) : null}
            {inv.issueDate ? <span className="tabular">· {inv.issueDate}</span> : null}
          </div>
        </div>
        <PdfButton url={`/api/pdf/invoice/${inv.id}`} label={t("pdf")} />
      </header>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="overflow-hidden p-0 md:p-0">
          <Table caption={t("lines")}>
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
                  <Td>{l.description}</Td>
                  <Td numeric>
                    <QtyText value={l.qty} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={l.unitPrice} currency={false} />
                  </Td>
                  <Td numeric>
                    <MoneyText value={l.lineTotal} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </Card>
        <aside className="space-y-4">
          <HeroKpiCard
            label={t("total")}
            value={<MoneyText value={inv.total} />}
            body={inv.discount !== "0.00" ? `${t("discount")}: ${inv.discount}` : undefined}
          />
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
                  <Input id="i-issue" name="issueDate" type="date" defaultValue={today} />
                </Field>
                <Field id="i-due" label={t("dueDate")} hint={t("dueHint")}>
                  <Input id="i-due" name="dueDate" type="date" />
                </Field>
                <InlineError error={error} />
                <div className="flex justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-danger-600"
                    onClick={() =>
                      run(
                        () => deleteDraftInvoiceAction({ invoiceId: inv.id }),
                        () => router.push("/finance/invoices"),
                      )
                    }
                  >
                    <Trash2 aria-hidden />
                    {tc("remove")}
                  </Button>
                  <Button type="submit" loading={pending}>
                    {t("issue")}
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}
          {inv.billTo ? (
            <Card className="text-sm">
              <p className="text-ink-500">{t("billTo")}</p>
              <p className="font-medium text-ink-900">{inv.billTo.name}</p>
              {inv.billTo.phone ? <bdi dir="ltr">{inv.billTo.phone}</bdi> : null}
              {inv.dueDate ? (
                <p className="mt-2 text-ink-500 tabular">
                  {t("dueDate")}: {inv.dueDate}
                </p>
              ) : null}
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}
