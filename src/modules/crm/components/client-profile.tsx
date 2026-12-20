"use client";
import { BellRing, Calculator, CalendarPlus, CheckCircle2, FilePlus2, Pencil, StickyNote, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { MoreMenu } from "@/components/trust/more-menu";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateTimeInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabCount } from "@/components/ui/tabs";
import { useActionRunner } from "@/lib/actions/use-action";
import { cairoLocalToIso } from "@/lib/time";
import { EstimateStatusChip } from "@/modules/estimates/components/status";
import { createQuotationAction } from "@/modules/quotations/actions";
import { QuotationStatusChip } from "@/modules/quotations/components/status";
import {
  addActivityAction,
  cancelVisitAction,
  completeVisitAction,
  scheduleVisitAction,
  setNextActionAction,
} from "../actions";
import type { ClientProfile } from "../repo";
import { ACTIVITY_TYPES } from "../schema";
import { ClientSheet } from "./client-form";
import { StageChip } from "./pipeline-screen";

type Dlg =
  | { kind: "note" }
  | { kind: "next" }
  | { kind: "visit" }
  | { kind: "complete"; visitId: string }
  | { kind: "cancel"; visitId: string }
  | null;

export function ClientProfileScreen({
  p,
  regions,
  staff,
  canManage,
  canQuote,
}: {
  p: ClientProfile;
  regions: { id: string; nameAr: string }[];
  staff: { id: string; name: string }[];
  canManage: boolean;
  canQuote: boolean;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const { run, pending } = useActionRunner();
  const c = p.client;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-ink-500">
            <Link href="/clients" className="tap-area hover:underline">
              {t("title")}
            </Link>{" "}
            / <bdi dir="ltr">{c.code}</bdi>
          </p>
          <h1 className="mt-1 font-display text-2xl text-ink-900">{c.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
            <StageChip stage={c.stage} />
            <bdi dir="ltr">{c.phone}</bdi>
            {c.region ? <span>· {c.region.nameAr}</span> : null}
            {c.source ? <span>· {t(`sources.${c.source}`)}</span> : null}
            {c.owner ? <span>· {c.owner.name}</span> : null}
          </div>
          {c.nextAction ? (
            <p
              className={`mt-2 text-sm ${c.nextActionAt && new Date(c.nextActionAt) < new Date() ? "text-danger-600" : "text-ink-700"}`}
            >
              {t("fields.nextAction")}: {c.nextAction}
              {c.nextActionAt ? (
                <>
                  {" "}
                  · <DateText value={c.nextActionAt} time />
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <>
              <Button variant="secondary" wrap onClick={() => setDlg({ kind: "note" })}>
                <StickyNote aria-hidden />
                {t("addNote")}
              </Button>
              <Button variant="secondary" onClick={() => setDlg({ kind: "visit" })}>
                <CalendarPlus aria-hidden />
                {t("scheduleVisit")}
              </Button>
            </>
          ) : null}
          {canManage ? (
            <Button variant="secondary" asChild>
              <Link href={`/estimates?new=1&client=${c.id}`}>
                <Calculator aria-hidden />
                {t("newEstimate")}
              </Link>
            </Button>
          ) : null}
          {canQuote ? (
            <Button
              loading={pending}
              onClick={() =>
                run(
                  () => createQuotationAction({ clientId: c.id, serviceIds: [] }),
                  (r) => router.push(`/quotations/${r.quotationId}`),
                )
              }
            >
              <FilePlus2 aria-hidden />
              {t("newQuotation")}
            </Button>
          ) : null}
          {canManage ? (
            <MoreMenu
              items={[
                { label: t("editClient"), icon: <Pencil aria-hidden />, onSelect: () => setEdit(true) },
                { label: t("nextAction"), icon: <BellRing aria-hidden />, onSelect: () => setDlg({ kind: "next" }) },
              ]}
            />
          ) : null}
        </div>
      </header>

      <Tabs defaultValue="timeline">
        <TabsList className="mb-4">
          <TabsTrigger value="timeline">{t("tabs.timeline")}</TabsTrigger>
          <TabsTrigger value="visits">
            {t("tabs.visits")} <TabCount n={p.visits.length} />
          </TabsTrigger>
          <TabsTrigger value="quotations">
            {t("tabs.quotations")} <TabCount n={p.quotations.length} />
          </TabsTrigger>
          <TabsTrigger value="estimates">
            {t("tabs.estimates")} <TabCount n={p.estimates.length} />
          </TabsTrigger>
          <TabsTrigger value="invoices">
            {t("tabs.invoices")} <TabCount n={p.invoices.length} />
          </TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <Card>
            {p.timeline.length === 0 ? (
              <EmptyState title={t("noActivity")} />
            ) : (
              <ol className="relative space-y-4 border-s border-ink-200 ps-6" data-testid="timeline">
                {p.timeline.map((a) => (
                  <li key={a.id} className="relative">
                    <span
                      aria-hidden
                      className="absolute -start-[1.85rem] top-1 size-3 rounded-full bg-gold-500 ring-4 ring-surface"
                    />
                    <p className="text-sm text-ink-900">
                      <span className="font-medium">
                        {t.has(`activity.${a.type}`) ? t(`activity.${a.type}`) : a.type}
                      </span>
                      {a.type === "stage_change" && a.data?.to ? (
                        <span> → {t(`stages.${String(a.data.to)}`)}</span>
                      ) : null}
                    </p>
                    {a.body && a.type !== "stage_change" ? (
                      <p className="text-sm whitespace-pre-line text-ink-700">{a.body}</p>
                    ) : null}
                    <p className="text-xs text-ink-500 tabular">
                      <DateText value={a.at} time />
                      {a.actorName ? ` · ${a.actorName}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="visits">
          <Card className="overflow-clip p-0 md:p-0">
            {p.visits.length === 0 ? (
              <EmptyState title={t("noVisits")} />
            ) : (
              <Table stack caption={t("tabs.visits")}>
                <THead>
                  <tr>
                    <Th>{tc("date")}</Th>
                    <Th>{t("visit.engineer")}</Th>
                    <Th>{t("visit.paid")}</Th>
                    <Th>{t("visit.status")}</Th>
                    <Th>{t("visit.outcome")}</Th>
                    <Th>
                      <span className="sr-only">{tc("actions")}</span>
                    </Th>
                  </tr>
                </THead>
                <TBody>
                  {p.visits.map((v) => (
                    <Tr key={v.id}>
                      <Td className="text-ink-900 tabular" lead>
                        <DateText value={v.scheduledAt} time />
                      </Td>
                      <Td label={t("visit.engineer")}>{v.engineerName ?? "—"}</Td>
                      <Td label={t("visit.paid")}>{v.isPaid ? t("visit.paidYes") : t("visit.free")}</Td>
                      <Td side>
                        <StatusChip
                          tone={v.status === "DONE" ? "success" : v.status === "CANCELLED" ? "neutral" : "info"}
                        >
                          {t(`visit.statuses.${v.status}`)}
                        </StatusChip>
                      </Td>
                      <Td className="text-ink-500" label={t("visit.outcome")} full>
                        {v.outcome ?? v.cancelReason ?? "—"}
                      </Td>
                      <Td className="space-x-1 whitespace-nowrap md:text-end">
                        {canManage && v.status === "SCHEDULED" ? (
                          <>
                            <Button
                              size="sm"
                              variant="tonal"
                              onClick={() => setDlg({ kind: "complete", visitId: v.id })}
                            >
                              <CheckCircle2 aria-hidden />
                              {t("visit.complete")}
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={t("visit.cancel")}
                              onClick={() => setDlg({ kind: "cancel", visitId: v.id })}
                            >
                              <XCircle aria-hidden />
                            </Button>
                          </>
                        ) : null}
                        {canQuote && v.isPaid && !v.quotationId && v.status !== "CANCELLED" ? (
                          <Button
                            size="sm"
                            variant="tonal"
                            onClick={() =>
                              run(
                                () => createQuotationAction({ clientId: c.id, fromVisitId: v.id, serviceIds: [] }),
                                (r) => router.push(`/quotations/${r.quotationId}`),
                              )
                            }
                          >
                            {t("visit.makeQuotation")}
                          </Button>
                        ) : null}
                        {v.quotationId ? (
                          <Link
                            href={`/quotations/${v.quotationId}`}
                            className="text-sm text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900"
                          >
                            {t("visit.openQuotation")}
                          </Link>
                        ) : null}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="quotations">
          <DocTable
            rows={p.quotations.map((q) => ({
              id: q.id,
              href: `/quotations/${q.id}`,
              number: q.number,
              status: <QuotationStatusChip status={q.status} />,
              total: q.total,
            }))}
            empty={t("noQuotations")}
          />
        </TabsContent>
        <TabsContent value="estimates">
          <DocTable
            rows={p.estimates.map((e) => ({
              id: e.id,
              href: `/estimates/${e.id}/v/${e.versionNo}`,
              number: `${e.number ?? ""} — ${e.title}`,
              status: <EstimateStatusChip status={e.status} />,
              total: e.grandTotal,
            }))}
            empty={t("noEstimates")}
          />
        </TabsContent>
        <TabsContent value="invoices">
          <DocTable
            rows={p.invoices.map((i) => ({
              id: i.id,
              href: `/finance/invoices/${i.id}`,
              number: i.number ?? t("draftInvoice"),
              status: (
                <StatusChip tone={i.status === "PAID" ? "success" : i.status === "DRAFT" ? "neutral" : "warning"}>
                  {t(`invoiceStatus.${i.status}`)}
                </StatusChip>
              ),
              total: i.total,
            }))}
            empty={t("noInvoices")}
          />
        </TabsContent>
      </Tabs>

      <Sheet open={edit} onOpenChange={setEdit}>
        {edit ? (
          <ClientSheet
            initial={{ ...c, regionId: c.region?.id ?? null, ownerUserId: c.owner?.id ?? null }}
            regions={regions}
            staff={staff}
            onDone={() => setEdit(false)}
          />
        ) : null}
      </Sheet>
      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg ? <ProfileDialog dlg={dlg} clientId={c.id} staff={staff} onDone={() => setDlg(null)} /> : null}
      </Dialog>
    </>
  );
}

function DocTable({
  rows,
  empty,
}: {
  rows: { id: string; href: string; number: string; status: React.ReactNode; total: string }[];
  empty: string;
}) {
  const tc = useTranslations("common");
  return (
    <Card className="overflow-clip p-0 md:p-0">
      {rows.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <Table stack caption={empty}>
          <THead>
            <tr>
              <Th>{tc("name")}</Th>
              <Th>{tc("status")}</Th>
              <Th numeric>{tc("total")}</Th>
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td lead>
                  <RowLink href={r.href}>
                    <bdi>{r.number}</bdi>
                  </RowLink>
                </Td>
                <Td side>{r.status}</Td>
                <Td numeric label={tc("total")}>
                  <MoneyText value={r.total} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function ProfileDialog({
  dlg,
  clientId,
  staff,
  onDone,
}: {
  dlg: NonNullable<Dlg>;
  clientId: string;
  staff: { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [paid, setPaid] = useState(false);
  const done = () => {
    toast.success(tc("saved"));
    onDone();
  };
  const title =
    dlg.kind === "note"
      ? t("addNote")
      : dlg.kind === "next"
        ? t("nextAction")
        : dlg.kind === "visit"
          ? t("scheduleVisit")
          : dlg.kind === "complete"
            ? t("visit.complete")
            : t("visit.cancel");
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription className="sr-only">{title}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          if (dlg.kind === "note")
            run(
              () =>
                addActivityAction({ clientId, type: s("type") as (typeof ACTIVITY_TYPES)[number], body: s("body") }),
              done,
              { inline: true },
            );
          else if (dlg.kind === "next")
            run(
              () =>
                setNextActionAction({
                  clientId,
                  nextAction: s("nextAction"),
                  nextActionAt: s("nextActionAt") ? cairoLocalToIso(s("nextActionAt")) : "",
                }),
              done,
              { inline: true },
            );
          else if (dlg.kind === "visit")
            run(
              () =>
                scheduleVisitAction({
                  clientId,
                  scheduledAt: cairoLocalToIso(s("scheduledAt")),
                  engineerId: s("engineerId"),
                  address: s("address"),
                  isPaid: paid,
                }),
              done,
              { inline: true },
            );
          else if (dlg.kind === "complete")
            run(() => completeVisitAction({ visitId: dlg.visitId, outcome: s("outcome"), clientId }), done, {
              inline: true,
            });
          else
            run(() => cancelVisitAction({ visitId: dlg.visitId, reason: s("reason"), clientId }), done, {
              inline: true,
            });
        }}
      >
        {dlg.kind === "note" ? (
          <>
            <Field id="a-type" label={t("activityType")}>
              <NativeSelect id="a-type" name="type" defaultValue="call">
                {ACTIVITY_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`activity.${x}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="a-body" label={tc("notes")}>
              <Textarea id="a-body" name="body" required minLength={2} autoFocus />
            </Field>
          </>
        ) : null}
        {dlg.kind === "next" ? (
          <>
            <Field id="n-text" label={t("fields.nextAction")}>
              <Input id="n-text" name="nextAction" required autoFocus />
            </Field>
            <Field id="n-at" label={tc("dateTime")}>
              <DateTimeInput id="n-at" name="nextActionAt" label={tc("dateTime")} />
            </Field>
          </>
        ) : null}
        {dlg.kind === "visit" ? (
          <>
            <Field id="v-at" label={tc("dateTime")}>
              <DateTimeInput id="v-at" name="scheduledAt" label={tc("dateTime")} autoFocus />
            </Field>
            <Field id="v-eng" label={t("visit.engineer")}>
              <NativeSelect id="v-eng" name="engineerId" defaultValue="">
                <option value="">{tc("none")}</option>
                {staff.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="v-addr" label={t("fields.address")}>
              <Input id="v-addr" name="address" />
            </Field>
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <Checkbox checked={paid} onChange={(e) => setPaid(e.target.checked)} />
              {t("visit.paidYes")}
            </label>
          </>
        ) : null}
        {dlg.kind === "complete" ? (
          <Field id="v-out" label={t("visit.outcome")}>
            <Textarea id="v-out" name="outcome" required minLength={2} autoFocus />
          </Field>
        ) : null}
        {dlg.kind === "cancel" ? (
          <Field id="v-reason" label={tc("reason")}>
            <Textarea id="v-reason" name="reason" required minLength={3} autoFocus />
          </Field>
        ) : null}
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
