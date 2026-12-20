"use client";
import { Check, ImageIcon, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { TableScroller } from "@/components/trust/table-scroller";
import { KpiCard } from "@/components/trust/kpi-card";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { useActionRunner, useErrorText } from "@/lib/actions/use-action";
import { dmy } from "@/lib/time";
import { closeSessionAction, decideExceptionAction } from "../actions";
import type { ExceptionRow } from "../repo";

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
    morning: { status: string; note: string | null; late: boolean; postedAt: string } | null;
  }[];
  notCheckedIn: { id: string; name: string }[];
};

export function AttendanceBoard({ board, canManage }: { board: Board; canManage: boolean }) {
  const t = useTranslations("attendance");
  const f = useFmt();
  const [closing, setClosing] = useState<string | null>(null);
  const silent = board.sites.filter((s) => !s.morning);
  const withReason = board.sites.filter((s) => s.morning && s.morning.status !== "RUNNING");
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
          {silent.length === 0 && withReason.length === 0 ? (
            <p className="text-sm text-ink-500">{t("board.allRunning")}</p>
          ) : (
            <ul className="divide-y divide-ink-100 text-sm">
              {silent.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <span>{s.name}</span>
                  <StatusChip tone="warning">{t("board.silent")}</StatusChip>
                </li>
              ))}
              {withReason.map((s) => (
                <li key={s.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span>{s.name}</span>
                    <StatusChip tone="info">{t(`morning.${s.morning!.status}`)}</StatusChip>
                  </div>
                  {s.morning!.note ? <p className="text-xs text-ink-500">{s.morning!.note}</p> : null}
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
}: {
  page: { rows: ExceptionRow[]; total: number; pageSize: number };
  pageNo: number;
  status: string;
}) {
  const t = useTranslations("attendance");
  const tc = useTranslations("common");
  const f = useFmt();
  const [deciding, setDeciding] = useState<{
    row: ExceptionRow;
    resolution: "CONFIRM" | "DISMISS" | "LEAVE" | "MISSION";
  } | null>(null);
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
                ) : r.detail ? (
                  <p className="text-xs text-ink-500">{detailText(t, r)}</p>
                ) : null}
                {r.status === "OPEN" ? (
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    <Button size="sm" variant="tonal" onClick={() => setDeciding({ row: r, resolution: "CONFIRM" })}>
                      <Check aria-hidden />
                      {t("exceptions.confirm")}
                    </Button>
                    {["LATE_ARRIVAL", "ABSENCE", "EARLY_LEAVE", "MISSING_IN", "MISSING_OUT"].includes(r.kind) ? (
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
                  </div>
                ) : (
                  <p className="text-sm text-ink-500">
                    {t(`exceptions.statuses.${r.status}`)}
                    {r.resolutionKind ? ` — ${t(`exceptions.resolutionKinds.${r.resolutionKind}`)}` : ""}
                    {r.resolution ? ` · ${r.resolution}` : ""}
                  </p>
                )}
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
    </div>
  );
}

function detailText(t: ReturnType<typeof useTranslations<"attendance">>, r: ExceptionRow) {
  const d = r.detail ?? {};
  if (typeof d.lateMinutes === "number") return t("exceptions.lateBy", { m: d.lateMinutes });
  if (typeof d.earlyLeaveMinutes === "number") return t("exceptions.earlyBy", { m: d.earlyLeaveMinutes });
  if (typeof d.attempts === "number") return t("exceptions.attempts", { n: d.attempts });
  return "";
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
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t(`exceptions.resolutions.${resolution}`)}</DialogTitle>
        <DialogDescription>
          {t(`kinds.${row.kind}`)} — {row.employee.fullName}
        </DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => decideExceptionAction({ exceptionId: row.id, resolution, note: note || null }),
              () => {
                toast.success(t("exceptions.decided"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          {resolution === "CONFIRM" ? (
            <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">{t("exceptions.confirmHint")}</p>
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
              {t(`exceptions.resolutions.${resolution}`)}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Preview = {
  alreadyImported: boolean;
  rows: number;
  errors: { row: number; message: string }[];
  periodFrom: string | null;
  periodTo: string | null;
  unknownRefs: string[];
  problems: {
    ref: string;
    employee: string | null;
    workDate: string;
    first: string | null;
    last: string | null;
    duplicates: number;
    problems: string[];
  }[];
};

export function FingerprintImport() {
  const t = useTranslations("attendance.fingerprint");
  const tc = useTranslations("common");
  const tk = useTranslations("attendance.kinds");
  const errorText = useErrorText();
  const router = useRouter();
  const f = useFmt();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = async (mode: "preview" | "commit") => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    const res = await fetch(`/api/attendance/fingerprint?mode=${mode}`, { method: "POST", body: form });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!body?.ok) return setError(body ? errorText(body) : t("failed"));
    if (mode === "preview") setPreview(body.data as Preview);
    else {
      toast.success(t("imported", { n: (body.data as { inserted: number }).inserted }));
      setPreview(null);
      setFile(null);
      router.push("/attendance/exceptions");
    }
  };
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <Field id="fp-file" label={t("file")} hint={t("fileHint")}>
          <Input
            id="fp-file"
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => (setFile(e.target.files?.[0] ?? null), setPreview(null))}
          />
        </Field>
        <InlineError error={error} />
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!file} loading={busy && !preview} onClick={() => call("preview")}>
            {t("preview")}
          </Button>
          {preview && !preview.alreadyImported ? (
            <Button loading={busy} onClick={() => call("commit")}>
              {t("commit")}
            </Button>
          ) : null}
        </div>
      </Card>
      {preview ? (
        <Card className="overflow-clip p-0 md:p-0">
          <div className="space-y-1 px-4 pt-4 pb-3 text-sm">
            <p className="font-medium text-ink-900">
              {t("summary", {
                rows: preview.rows,
                from: preview.periodFrom ? dmy(preview.periodFrom) : "—",
                to: preview.periodTo ? dmy(preview.periodTo) : "—",
              })}
            </p>
            {preview.alreadyImported ? <p className="text-danger-600">{t("already")}</p> : null}
            {preview.unknownRefs.length ? (
              <p className="text-warning-700">
                {t("unknown", { refs: preview.unknownRefs.join(tc("listSeparator")) })}
              </p>
            ) : null}
            {preview.errors.length ? (
              <p className="text-warning-700">{t("badRows", { n: preview.errors.length })}</p>
            ) : null}
          </div>
          {preview.problems.length === 0 ? (
            <EmptyState title={t("noProblems")} />
          ) : (
            <Table stack caption={t("problems")}>
              <THead>
                <tr>
                  <Th>{t("employee")}</Th>
                  <Th>{t("day")}</Th>
                  <Th>{t("first")}</Th>
                  <Th>{t("last")}</Th>
                  <Th>{t("problems")}</Th>
                </tr>
              </THead>
              <TBody>
                {preview.problems.map((p) => (
                  <Tr key={`${p.ref}-${p.workDate}`}>
                    <Td lead>{p.employee ?? <bdi dir="ltr">{p.ref}</bdi>}</Td>
                    <Td className="tabular" label={t("day")}>
                      <DateText value={p.workDate} />
                    </Td>
                    <Td className="tabular" label={t("first")}>
                      {p.first ? f.time.format(new Date(p.first)) : "—"}
                    </Td>
                    <Td className="tabular" label={t("last")}>
                      {p.last ? f.time.format(new Date(p.last)) : "—"}
                    </Td>
                    <Td className="text-sm" label={t("problems")}>
                      {p.problems.map((k) => tk(k)).join(tc("listSeparator"))}
                      {p.duplicates ? (
                        <span className="ms-1 text-xs text-ink-500">{t("duplicates", { n: p.duplicates })}</span>
                      ) : null}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      ) : null}
    </div>
  );
}

/** One mark per day, in the legend's order. Signs are the same everywhere; initials (null here) are in the messages. */
const DAY_MARKS = {
  PRESENT: "✓",
  LATE: null,
  ABSENT: null,
  INCOMPLETE: "?",
  LEAVE: null,
  MISSION: null,
  HOLIDAY: null,
  WEEKEND: "○",
} as const;
type DayMark = keyof typeof DAY_MARKS;
const CELL_TONE: Record<string, string> = {
  PRESENT: "text-success-600",
  LATE: "text-warning-700",
  ABSENT: "text-danger-600",
  INCOMPLETE: "text-warning-700",
  LEAVE: "text-info-600",
  MISSION: "text-info-600",
};

export function MonthSheet({
  sheet,
}: {
  sheet: {
    month: string;
    dates: string[];
    rows: {
      employee: { id: string; code: string; fullName: string };
      days: ({ status: string; lateMinutes: number; exceptions: number } | null)[];
    }[];
  };
}) {
  const t = useTranslations("attendance");
  const days = Object.keys(DAY_MARKS) as DayMark[];
  const letters: Record<string, string> = Object.fromEntries(
    days.map((s) => [s, DAY_MARKS[s] ?? t(`sheet.marks.${s as "LATE" | "ABSENT" | "LEAVE" | "MISSION" | "HOLIDAY"}`)]),
  );
  return (
    <Card className="overflow-clip p-0 md:p-0">
      <TableScroller label={t("sheet.title")}>
        <table className="min-w-full border-collapse text-xs">
          <caption className="sr-only">{t("sheet.title")}</caption>
          <thead>
            <tr className="bg-ink-100">
              <th scope="col" className="sticky start-0 z-10 bg-ink-100 px-3 py-2 text-start font-medium">
                {t("board.person")}
              </th>
              {sheet.dates.map((d) => (
                <th key={d} scope="col" className="px-1 py-2 text-center font-medium tabular">
                  {Number(d.slice(8))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((r) => (
              <tr key={r.employee.id} className="border-t border-ink-100">
                <th
                  scope="row"
                  className="sticky start-0 z-10 max-w-36 truncate bg-surface px-3 py-2 text-start font-normal sm:max-w-none"
                >
                  {r.employee.fullName}
                </th>
                {r.days.map((d, k) => (
                  <td
                    key={k}
                    className={`px-1 py-2 text-center ${d ? (CELL_TONE[d.status] ?? "text-ink-500") : "text-ink-200"}`}
                    title={d ? t(`dayStatus.${d.status}`) : undefined}
                  >
                    <span role="img" aria-label={d ? t(`dayStatus.${d.status}`) : t("sheet.noData")}>
                      {d ? (letters[d.status] ?? "") : "–"}
                    </span>
                    {d?.exceptions ? (
                      <span className="mx-auto mt-0.5 block size-1.5 rounded-full bg-danger-600">
                        <span className="sr-only">{t("sheet.exceptions", { n: d.exceptions })}</span>
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroller>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-xs text-ink-700">
        {days.map((s) => (
          <li key={s}>
            <span aria-hidden className={`inline-block min-w-4 font-medium ${CELL_TONE[s] ?? "text-ink-500"}`}>
              {letters[s]}
            </span>{" "}
            {t(`dayStatus.${s}`)}
          </li>
        ))}
        <li>
          <span aria-hidden className="me-1.5 inline-block size-1.5 rounded-full bg-danger-600 align-middle" />
          {t("sheet.exceptionMark")}
        </li>
      </ul>
    </Card>
  );
}
