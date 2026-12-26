"use client";
import { BellRing, Calculator, CalendarPlus, CheckCircle2, FilePlus2, Pencil, StickyNote } from "lucide-react";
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
import { DateInput, TimeInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabCount } from "@/components/ui/tabs";
import { useActionRunner } from "@/lib/actions/use-action";
import { cairoHm, cairoLocalToIso, workDateOf } from "@/lib/time";
import { EstimateStatusChip } from "@/modules/estimates/components/status";
import { createQuotationAction } from "@/modules/quotations/actions";
import { QuotationStatusChip } from "@/modules/quotations/components/status";
import { addActivityAction, completeNextActionAction, setNextActionAction } from "../actions";
import type { ClientProfile } from "../repo";
import { ACTIVITY_TYPES } from "../schema";
import { describeActivity } from "../timeline";
import { DetailsCard, FilesTab, PaymentsTab, PortalCard, ProjectsTab } from "./client-cards";
import { ClientSheet } from "./client-form";
import { StageChip } from "./pipeline-screen";
import { StageMenu, useStageMove } from "./stage-menu";
import { MapButton, VisitActions, VisitDialog, VisitPhotos, type VisitDlg } from "./visit-parts";

type Dlg = { kind: "note" } | { kind: "next" } | null;
const TABS = ["timeline", "visits", "quotations", "estimates", "projects", "payments", "files"] as const;
type Tab = (typeof TABS)[number];

export function ClientProfileScreen({
  p,
  regions,
  staff,
  canManage,
  canQuote,
  canAccount,
  openVisit,
}: {
  p: ClientProfile;
  regions: { id: string; nameAr: string }[];
  staff: { id: string; name: string }[];
  canManage: boolean;
  canQuote: boolean;
  /** May create the client's portal account. */
  canAccount: boolean;
  /** A notification named a visit: the page opens on the visits. */
  openVisit?: string | null;
}) {
  const t = useTranslations("crm");
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [visitDlg, setVisitDlg] = useState<VisitDlg | null>(null);
  const [tab, setTab] = useState<Tab>(openVisit ? "visits" : "timeline");
  const { run, pending } = useActionRunner();
  const { move, dialog } = useStageMove();
  const c = p.client;
  const finance = p.totals !== null;
  const shown = TABS.filter((x) => x !== "payments" || finance);
  const count: Partial<Record<Tab, number>> = {
    visits: p.visits.length,
    quotations: p.quotations.length,
    estimates: p.estimates.length,
    projects: p.projects.length,
    files: p.files.length,
  };
  // the dialog keeps showing the visit as the server has it now (a photo just added included)
  const current =
    visitDlg && visitDlg.kind !== "new"
      ? { ...visitDlg, visit: p.visits.find((v) => v.id === visitDlg.visit.id) ?? visitDlg.visit }
      : visitDlg;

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
            {p.prepPaid ? <StatusChip tone="success">{t("prepPaid")}</StatusChip> : null}
            <bdi dir="ltr">{c.phone}</bdi>
            {c.region ? <span>· {c.region.nameAr}</span> : null}
          </div>
          {c.nextAction ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <p
                className={`text-sm ${c.nextActionAt && new Date(c.nextActionAt) < new Date() ? "text-danger-600" : "text-ink-700"}`}
              >
                {t("fields.nextAction")}: {c.nextAction}
                {c.nextActionAt ? (
                  <>
                    {" "}
                    · <DateText value={c.nextActionAt} time />
                  </>
                ) : null}
              </p>
              {canManage ? (
                <Button
                  size="sm"
                  variant="tonal"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => completeNextActionAction({ clientId: c.id }),
                      () => toast.success(t("nextDone")),
                    )
                  }
                >
                  <CheckCircle2 aria-hidden />
                  {t("markNextDone")}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <>
              <StageMenu client={{ ...c, projectStage: p.projectStage }} onMove={move} />
              <Button variant="secondary" wrap onClick={() => setDlg({ kind: "note" })}>
                <StickyNote aria-hidden />
                {t("addNote")}
              </Button>
              <Button variant="secondary" onClick={() => setVisitDlg({ kind: "new", clientId: c.id })}>
                <CalendarPlus aria-hidden />
                {t("scheduleVisit")}
              </Button>
              <Button variant="secondary" asChild>
                <Link href={`/estimates?new=1&client=${c.id}`}>
                  <Calculator aria-hidden />
                  {t("newEstimate")}
                </Link>
              </Button>
            </>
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

      <div className="mb-4 grid gap-4 lg:grid-cols-[2fr_1fr]">
        <DetailsCard c={c} />
        <PortalCard p={p} canCreate={canAccount} />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList className="mb-4">
          {shown.map((x) => (
            <TabsTrigger key={x} value={x}>
              {t(`tabs.${x}`)} {count[x] === undefined ? null : <TabCount n={count[x]!} />}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="timeline">
          <Card>
            {p.timeline.length === 0 ? (
              <EmptyState title={t("noActivity")} />
            ) : (
              <Timeline rows={p.timeline} finance={finance} onVisit={() => setTab("visits")} />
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
                    <Th>{t("visit.when")}</Th>
                    <Th>{t("visit.engineer")}</Th>
                    <Th>{t("visit.paid")}</Th>
                    <Th>{t("visit.status")}</Th>
                    <Th>{t("visit.outcome")}</Th>
                    <Th>
                      <span className="sr-only">{t("visit.actions")}</span>
                    </Th>
                  </tr>
                </THead>
                <TBody>
                  {p.visits.map((v) => (
                    <Tr key={v.id} data-testid={`visit-${v.id}`}>
                      <Td className="text-ink-900" lead>
                        <span className={`tabular ${v.id === openVisit ? "rounded bg-gold-100 px-1" : ""}`}>
                          <DateText value={v.scheduledAt} time />
                        </span>
                        {v.address ? <span className="block text-xs text-ink-500">{v.address}</span> : null}
                        <MapButton lat={v.lat} lng={v.lng} />
                        {v.notes ? <span className="block text-xs text-ink-500">{v.notes}</span> : null}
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
                        <VisitPhotos ids={v.photos} />
                      </Td>
                      <Td className="space-x-1 md:text-end">
                        {canManage ? <VisitActions visit={v} clientId={c.id} onOpen={setVisitDlg} /> : null}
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
        <TabsContent value="projects">
          <ProjectsTab projects={p.projects} />
        </TabsContent>
        {finance ? (
          <TabsContent value="payments">
            <PaymentsTab p={p} />
          </TabsContent>
        ) : null}
        <TabsContent value="files">
          <FilesTab clientId={c.id} files={p.files} canManage={canManage} />
        </TabsContent>
      </Tabs>

      <Sheet open={edit} onOpenChange={setEdit}>
        {edit ? (
          <ClientSheet
            initial={{
              ...c,
              regionId: c.region?.id ?? null,
              regionName: c.region?.nameAr,
              ownerUserId: c.owner?.id ?? null,
              ownerName: c.owner?.name,
            }}
            regions={regions}
            staff={staff}
            onDone={() => setEdit(false)}
          />
        ) : null}
      </Sheet>
      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg ? <ProfileDialog dlg={dlg} client={c} onDone={() => setDlg(null)} /> : null}
      </Dialog>
      <Dialog open={current !== null} onOpenChange={(o) => !o && setVisitDlg(null)}>
        {current ? <VisitDialog dlg={current} staff={staff} onDone={() => setVisitDlg(null)} /> : null}
      </Dialog>
      {dialog}
    </>
  );
}

function Timeline({
  rows,
  finance,
  onVisit,
}: {
  rows: ClientProfile["timeline"];
  finance: boolean;
  onVisit: () => void;
}) {
  const t = useTranslations("crm");
  const link = "tap-area text-sm text-ink-900 underline decoration-ink-300 underline-offset-4";
  return (
    <ol className="relative space-y-4 border-s border-ink-200 ps-6" data-testid="timeline">
      {rows.map((a) => {
        const d = describeActivity(a);
        const title = t(`activity.${d.title}`);
        const money = d.href?.startsWith("/finance");
        return (
          <li key={a.id} className="relative">
            <span
              aria-hidden
              className="absolute -start-[1.85rem] top-1 size-3 rounded-full bg-gold-500 ring-4 ring-surface"
            />
            <p className="text-sm text-ink-900">
              <span className="font-medium">{title}</span>
              {d.stage ? <span> → {t(`stages.${d.stage}`)}</span> : null}
              {d.amount ? (
                <span>
                  {" "}
                  · <MoneyText value={d.amount} />
                </span>
              ) : null}
            </p>
            {d.detail ? (
              <p className="text-sm whitespace-pre-line text-ink-700">
                {d.detail.kind === "text"
                  ? d.detail.text
                  : d.detail.kind === "event"
                    ? t(`events.${d.detail.key}`)
                    : [t(`lostReasons.${d.detail.reason}`), d.detail.note].filter(Boolean).join(" · ")}
              </p>
            ) : null}
            <p className="text-xs text-ink-500 tabular">
              <DateText value={a.at} time />
              {a.actorName ? ` · ${a.actorName}` : ""}
            </p>
            {d.visitId ? (
              <button type="button" className={link} aria-label={`${t("openEntry")} — ${title}`} onClick={onVisit}>
                {t("openEntry")}
              </button>
            ) : d.href && (finance || !money) ? (
              <Link href={d.href} className={link} aria-label={`${t("openEntry")} — ${title}`}>
                {t("openEntry")}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ol>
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
  client,
  onDone,
}: {
  dlg: NonNullable<Dlg>;
  client: ClientProfile["client"];
  onDone: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  // the follow-up dialog opens with what is set now
  const [date, setDate] = useState(client.nextActionAt ? workDateOf(new Date(client.nextActionAt)) : "");
  const [time, setTime] = useState(client.nextActionAt ? cairoHm(client.nextActionAt) : "");
  const done = () => {
    toast.success(tc("saved"));
    onDone();
  };
  const title = dlg.kind === "note" ? t("addNote") : t("nextAction");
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
                addActivityAction({
                  clientId: client.id,
                  type: s("type") as (typeof ACTIVITY_TYPES)[number],
                  body: s("body"),
                }),
              done,
              { inline: true },
            );
          else
            run(
              () =>
                setNextActionAction({
                  clientId: client.id,
                  nextAction: s("nextAction"),
                  nextActionAt: date && time ? cairoLocalToIso(`${date}T${time}`) : "",
                }),
              done,
              { inline: true },
            );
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
        ) : (
          <>
            <Field id="n-text" label={t("fields.nextAction")}>
              <Input id="n-text" name="nextAction" required autoFocus defaultValue={client.nextAction ?? ""} />
            </Field>
            <Field id="n-at" label={tc("dateTime")}>
              <div className="grid gap-2 sm:grid-cols-2">
                <DateInput id="n-at" required value={date} onValueChange={setDate} />
                <TimeInput label={tc("dateTime")} required value={time} onValueChange={setTime} />
              </div>
            </Field>
          </>
        )}
        <InlineError error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {dlg.kind === "next" && (client.nextAction || client.nextActionAt) ? (
            <Button
              type="button"
              variant="quiet-danger"
              disabled={pending}
              onClick={() =>
                run(() => setNextActionAction({ clientId: client.id, nextAction: "", nextActionAt: "" }), done, {
                  inline: true,
                })
              }
            >
              {t("clearNext")}
            </Button>
          ) : null}
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
