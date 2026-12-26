"use client";
import { Check, ImageIcon, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { KpiCard } from "@/components/trust/kpi-card";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { closeSessionAction, decideExceptionAction } from "../actions";
import { detailMessage } from "../exception-text";
import type { ExceptionRow } from "../repo";
import { LEAVE_RESOLVABLE } from "../rules";
import { DayDialog, type DayKey } from "./day-dialog";

const EvidenceMap = dynamic(() => import("./evidence-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-56 w-full rounded-2xl" />,
});

const useFmt = () => {
  const locale = useLocale();
  const l = locale === "en" ? "en-GB" : "ar-EG-u-nu-latn";
  return {
    time: new Intl.DateTimeFormat(l, { timeStyle: "short", timeZone: "Africa/Cairo" }),
  };
};

type Board = {
  workDate: string;
  openExceptions: number;
  sessions: {
    id: string;
    user: { id: string; name: string };
    project: { id: string; code: string; name: string };
    checkInAt: string;
    checkOutAt: string | null;
    autoClosed: boolean;
    flagged: boolean;
    onSiteNow: boolean;
    pingsMissed: number;
    pingsOk: number;
  }[];
  sites: {
    id: string;
    code: string;
    name: string;
    morning: { status: string; note: string | null; late: boolean; postedAt: string; photos: string[] } | null;
  }[];
  notCheckedIn: { id: string; name: string }[];
};

export function AttendanceBoard({ board, canManage }: { board: Board; canManage: boolean }) {
  const t = useTranslations("attendance");
  const f = useFmt();
  const [closing, setClosing] = useState<string | null>(null);
  const silent = board.sites.filter((s) => !s.morning);
  return (
    <div className="space-y-4">
      <div className="phone-pair gap-3 [--pair-min:9.25rem] sm:grid-cols-2 md:gap-4 lg:grid-cols-4">
        <KpiCard
          label={t("board.openExceptions")}
          value={board.openExceptions}
          href="/attendance/exceptions"
          tone={board.openExceptions ? "attention" : "default"}
        />
        <KpiCard label={t("board.silentSites")} value={silent.length} tone={silent.length ? "attention" : "default"} />
        <KpiCard label={t("board.notCheckedIn")} value={board.notCheckedIn.length} />
        <KpiCard label={t("board.onSite")} value={board.sessions.filter((s) => s.onSiteNow).length} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-medium text-ink-900">{t("board.morning")}</h2>
          {board.sites.length === 0 ? (
            <p className="text-sm text-ink-500">{t("board.noActiveSites")}</p>
          ) : (
            <ul className="divide-y divide-ink-100 text-sm">
              {[...silent, ...board.sites.filter((s) => s.morning)].map((s) => (
                <li key={s.id} className="space-y-1 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 text-ink-900">{s.name}</span>
                    {s.morning ? (
                      <StatusChip tone={s.morning.status === "RUNNING" ? "success" : "info"}>
                        {t(`morning.${s.morning.status}`)}
                      </StatusChip>
                    ) : (
                      <StatusChip tone="warning">{t("board.silent")}</StatusChip>
                    )}
                  </div>
                  {s.morning ? (
                    <p className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
                      {t("board.posted", { time: f.time.format(new Date(s.morning.postedAt)) })}
                      {s.morning.late ? <StatusChip tone="warning">{t("board.late")}</StatusChip> : null}
                    </p>
                  ) : null}
                  {s.morning?.note ? <p className="text-xs text-ink-500">{s.morning.note}</p> : null}
                  {s.morning?.photos.length ? (
                    <div className="flex flex-wrap gap-2">
                      {s.morning.photos.map((id, i) => (
                        <a
                          key={id}
                          href={`/api/media/${id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden rounded-xl border border-ink-200"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                          <img
                            src={`/api/media/${id}?thumb=1`}
                            alt={t("board.morningPhoto", { site: s.name, n: i + 1 })}
                            className="size-20 object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-2 font-medium text-ink-900">{t("board.notCheckedIn")}</h2>
          {board.notCheckedIn.length === 0 ? (
            <p className="text-sm text-ink-500">{t("board.everyoneIn")}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {board.notCheckedIn.map((u) => (
                <li key={u.id}>
                  <StatusChip tone="neutral">{u.name}</StatusChip>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-clip p-0 md:p-0">
        <h2 className="px-4 pt-4 pb-3 font-medium text-ink-900">{t("board.sessions")}</h2>
        {board.sessions.length === 0 ? (
          <EmptyState title={t("board.noSessions")} />
        ) : (
          <Table stack caption={t("board.sessions")}>
            <THead>
              <tr>
                <Th>{t("board.person")}</Th>
                <Th>{t("board.site")}</Th>
                <Th>{t("board.in")}</Th>
                <Th>{t("board.out")}</Th>
                <Th>{t("board.pings")}</Th>
                {canManage ? (
                  <Th>
                    <span className="sr-only">{t("board.close")}</span>
                  </Th>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {board.sessions.map((s) => (
                <Tr key={s.id}>
                  <Td className="font-medium text-ink-900" lead>
                    {s.user.name}
                    {s.flagged ? (
                      <StatusChip tone="warning" className="ms-2">
                        {t("board.flagged")}
                      </StatusChip>
                    ) : null}
                  </Td>
                  <Td label={t("board.site")}>{s.project.name}</Td>
                  <Td className="tabular" label={t("board.in")}>
                    {f.time.format(new Date(s.checkInAt))}
                  </Td>
                  <Td className="tabular" label={t("board.out")}>
                    {s.checkOutAt ? (
                      f.time.format(new Date(s.checkOutAt))
                    ) : (
                      <StatusChip tone="success">{t("board.onSiteNow")}</StatusChip>
                    )}{" "}
                    {s.autoClosed ? (
                      <span className="ms-1 text-xs text-warning-700">{t("board.autoClosed")}</span>
                    ) : null}
                  </Td>
                  <Td className="text-sm" label={t("board.pings")}>
                    {t("board.pingsSummary", { ok: s.pingsOk, missed: s.pingsMissed })}
                  </Td>
                  {canManage ? (
                    <Td>
                      {s.onSiteNow ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${t("board.close")}: ${s.user.name}`}
                          onClick={() => setClosing(s.id)}
                        >
                          {t("board.close")}
                        </Button>
                      ) : null}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      {closing ? <CloseDialog sessionId={closing} onClose={() => setClosing(null)} /> : null}
    </div>
  );
}

function CloseDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const t = useTranslations("attendance");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("board.close")}</DialogTitle>
        <DialogDescription>{t("board.closeHint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => closeSessionAction({ sessionId, reason }),
              () => (onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          <Field id="cs-reason" label={tc("reason")}>
            <Textarea
              id="cs-reason"
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("board.close")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const TONE = { 1: "info", 2: "warning", 3: "danger" } as const;

export function ExceptionsQueue({
  page,
  pageNo,
  status,
  canManage,
  isOwner,
}: {
  page: { rows: ExceptionRow[]; total: number; pageSize: number };
  pageNo: number;
  status: string;
  canManage: boolean;
  isOwner: boolean;
}) {
  const t = useTranslations("attendance");
  const tc = useTranslations("common");
  const f = useFmt();
  const [deciding, setDeciding] = useState<{
    row: ExceptionRow;
    resolution: "CONFIRM" | "DISMISS" | "LEAVE" | "MISSION";
  } | null>(null);
  const [day, setDay] = useState<DayKey | null>(null);
  /** A new phone the office can accept or refuse: it has its own two buttons. */
  const newPhone = (r: ExceptionRow) => r.kind === "NEW_DEVICE" && !!r.detail?.deviceId;
  return (
    <div className="space-y-4">
      <FilterBar>
        <SelectFilter
          param="status"
          label={t("exceptions.statusLabel")}
          allLabel={t("exceptions.statuses.OPEN")}
          options={(["CONFIRMED", "DISMISSED"] as const).map((s) => ({
            value: s,
            label: t(`exceptions.statuses.${s}`),
          }))}
        />
      </FilterBar>
      {page.rows.length === 0 ? (
        <Card>
          <ListEmpty>
            <EmptyState title={t("exceptions.empty")} body={t("exceptions.emptyBody")} />
          </ListEmpty>
        </Card>
      ) : (
        <ul className="gap-4 space-y-3 md:space-y-4 lg:columns-2">
          {page.rows.map((r) => (
            <li key={r.id} className="break-inside-avoid">
              <Card className="flex flex-col gap-3" data-testid="exception-card">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip tone={TONE[r.severity as 1 | 2 | 3] ?? "info"}>{t(`kinds.${r.kind}`)}</StatusChip>
                  <span className="text-sm text-ink-700">{r.employee.fullName}</span>
                  <span className="text-xs text-ink-500 tabular">
                    <DateText value={r.workDate} />
                  </span>
                  {r.project ? <span className="text-xs text-ink-500">· {r.project.name}</span> : null}
                </div>
                {r.evidence ? (
                  <>
                    {r.evidence.site ? (
                      <EvidenceMap
                        site={r.evidence.site}
                        best={r.evidence.best}
                        accuracyM={r.evidence.accuracyM ? Number(r.evidence.accuracyM) : null}
                        label={t("exceptions.map")}
                      />
                    ) : null}
                    <p className="text-xs text-ink-500">
                      {t("exceptions.evidence", {
                        distance: r.evidence.distanceM ?? "—",
                        accuracy: r.evidence.accuracyM ?? "—",
                      })}
                      {r.evidence.reasons.length
                        ? ` · ${r.evidence.reasons.map((x) => (t.has(`reasons.${x}`) ? t(`reasons.${x}`) : t("reasons.OTHER"))).join(tc("listSeparator"))}`
                        : ""}
                    </p>
                    <div className="flex gap-2">
                      {[r.evidence.selfieId, r.evidence.sitePhotoId].filter(Boolean).map((id) => (
                        <a
                          key={id}
                          href={`/api/media/${id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden rounded-xl border border-ink-200"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                          <img
                            src={`/api/media/${id}?thumb=1`}
                            alt={t("exceptions.photo")}
                            className="size-24 object-cover"
                          />
                        </a>
                      ))}
                      {!r.evidence.selfieId && !r.evidence.sitePhotoId ? (
                        <ImageIcon aria-hidden className="size-6 text-ink-300" />
                      ) : null}
                    </div>
                  </>
                ) : null}
                <DetailText row={r} />
                {r.status === "OPEN" ? (
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {newPhone(r) ? (
                      <>
                        <Button
                          size="sm"
                          variant="tonal"
                          onClick={() => setDeciding({ row: r, resolution: "DISMISS" })}
                        >
                          <Check aria-hidden />
                          {t("exceptions.approvePhone")}
                        </Button>
                        <Button
                          size="sm"
                          variant="quiet-danger"
                          className="ms-auto"
                          onClick={() => setDeciding({ row: r, resolution: "CONFIRM" })}
                        >
                          <X aria-hidden />
                          {t("exceptions.rejectPhone")}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="tonal"
                          onClick={() => setDeciding({ row: r, resolution: "CONFIRM" })}
                        >
                          <Check aria-hidden />
                          {t("exceptions.confirm")}
                        </Button>
                        {LEAVE_RESOLVABLE.has(r.kind) ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setDeciding({ row: r, resolution: "LEAVE" })}
                            >
                              {t("exceptions.leave")}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setDeciding({ row: r, resolution: "MISSION" })}
                            >
                              {t("exceptions.mission")}
                            </Button>
                          </>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ms-auto"
                          onClick={() => setDeciding({ row: r, resolution: "DISMISS" })}
                        >
                          <X aria-hidden />
                          {t("exceptions.dismiss")}
                        </Button>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-ink-500">
                    {t(`exceptions.statuses.${r.status}`)}
                    {r.resolutionKind
                      ? ` — ${
                          newPhone(r) && r.resolutionKind !== "AUTO_CLEARED"
                            ? t(
                                r.resolutionKind === "CONFIRM"
                                  ? "exceptions.phoneRejected"
                                  : "exceptions.phoneApproved",
                              )
                            : t(`exceptions.resolutionKinds.${r.resolutionKind}`)
                        }`
                      : ""}
                    {r.resolution ? ` · ${r.resolution}` : ""}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onClick={() => setDay({ employeeId: r.employee.id, workDate: r.workDate })}
                >
                  {t("exceptions.openDay")}
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pager
        page={pageNo}
        total={page.total}
        pageSize={page.pageSize}
        labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
      />
      {deciding ? (
        <DecideDialog
          row={deciding.row}
          resolution={deciding.resolution}
          status={status}
          onClose={() => setDeciding(null)}
        />
      ) : null}
      {day ? <DayDialog day={day} canManage={canManage} isOwner={isOwner} onClose={() => setDay(null)} /> : null}
    </div>
  );
}

function DetailText({ row }: { row: ExceptionRow }) {
  const t = useTranslations("attendance");
  const f = useFmt();
  const m = detailMessage(row.kind, row.detail, row.ping);
  // lateness and early minutes say something even beside evidence; attempt counts are in the evidence line already
  if (!m || (row.evidence && m.key === "exceptions.attempts")) return null;
  const times = Object.fromEntries(Object.entries(m.times).map(([k, v]) => [k, f.time.format(new Date(v))]));
  return <p className="text-sm text-ink-700">{t(m.key, { ...m.values, ...times })}</p>;
}

function DecideDialog({
  row,
  resolution,
  onClose,
}: {
  row: ExceptionRow;
  resolution: "CONFIRM" | "DISMISS" | "LEAVE" | "MISSION";
  status: string;
  onClose: () => void;
}) {
  const t = useTranslations("attendance");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [note, setNote] = useState("");
  const [leaveType, setLeaveType] = useState<"ANNUAL" | "SICK" | "UNPAID">("ANNUAL");
  const phone = row.kind === "NEW_DEVICE" && !!row.detail?.deviceId;
  const title = phone
    ? t(resolution === "CONFIRM" ? "exceptions.rejectPhone" : "exceptions.approvePhone")
    : t(`exceptions.resolutions.${resolution}`);
  // only a whole day off becomes a leave record; lateness and the like are just excused
  const asksType = resolution === "LEAVE" && row.kind === "ABSENCE";
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {t(`kinds.${row.kind}`)} — {row.employee.fullName}
        </DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                decideExceptionAction({
                  exceptionId: row.id,
                  resolution,
                  note: note || null,
                  leaveType: asksType ? leaveType : undefined,
                }),
              () => {
                toast.success(t("exceptions.decided"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          {phone ? (
            <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
              {t(resolution === "CONFIRM" ? "exceptions.rejectPhoneHint" : "exceptions.approvePhoneHint")}
            </p>
          ) : resolution === "CONFIRM" ? (
            <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">{t("exceptions.confirmHint")}</p>
          ) : null}
          {asksType ? (
            <Field id="de-type" label={t("leave.type")}>
              <NativeSelect
                id="de-type"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as typeof leaveType)}
              >
                {(["ANNUAL", "SICK", "UNPAID"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(`leaveTypes.${k}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <Field id="de-note" label={`${tc("notes")} (${tc("optional")})`}>
            <Input id="de-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {title}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
