"use client";
/**
 * Field daily report (docs/modules/07 "Daily report"): prefilled with the day's tasks and the materials issued,
 * "مالحقتش" with a reason, optional photos. Sent through the outbox; written before check-out (phase 6).
 */
import { Camera, PackagePlus, RotateCcw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";
import { useCachedRead } from "@/field/cache";
import { api } from "@/field/device";
import { KeptNotice, useRefusalText } from "@/field/kept-notice";
import { keepPages } from "@/field/pages";
import { mediaStep } from "@/field/photos";
import { sendWrite } from "@/field/send";
import { draftView } from "@/field/views";
import { normalizeArabic } from "@/lib/arabic";
import { formatQty } from "@/lib/money";
import { RequestSheet } from "@/modules/inventory/components/field-sheets";
import type { MaterialOption, StoreRow } from "@/modules/inventory/repo";
import { UrgentChip } from "@/modules/tasks/components/urgent-chip";

type Draft = {
  project: { id: string; name: string; code: string };
  workDate: string;
  editable: boolean;
  hasSession: boolean;
  open: boolean;
  tasks: {
    id: string;
    title: string;
    priority: number;
    status: string;
    blockedReason: string | null;
    doneQty: string | null;
    photos: number;
  }[];
  issued: { id: string; material: string; qty: string; unit: string }[];
  requests: { id: string; status: string; lines: { material: string; qty: string; unit: string }[] }[];
  report: {
    status: "SUBMITTED" | "INCOMPLETE" | "MISSING" | "ACCEPTED" | "REJECTED";
    summary: string | null;
    problems: string | null;
    tomorrowNeeds: string | null;
    workersCount: number | null;
    incompleteReason: string | null;
    reviewComment: string | null;
    isLate: boolean;
  } | null;
};

type Materials = { rows: StoreRow[]; materials: MaterialOption[] };

/** "اطلب خامات": the site store's own request sheet, opened here so what is typed and photographed stays. */
function RequestMaterials({ projectId, onSent }: { projectId: string; onSent: () => void }) {
  const t = useTranslations("field.report");
  const tf = useTranslations("fieldStore");
  const ts = useTranslations("stock");
  const [open, setOpen] = useState(false);
  const { data } = useCachedRead<Materials>(`store:${projectId}`, `/api/v1/field/projects/${projectId}/store`, 0);
  const search = async (q: string) => {
    const kept = data?.materials ?? [];
    if (!q) return kept;
    const r = await api<MaterialOption[]>(`/api/v1/field/projects/${projectId}/materials?q=${encodeURIComponent(q)}`);
    if (r.ok) return r.data;
    const key = normalizeArabic(q);
    return kept.filter((m) => normalizeArabic(m.name).includes(key));
  };
  return (
    <>
      <Button variant="secondary" className="min-h-12 w-full" disabled={!data} onClick={() => setOpen(true)}>
        <PackagePlus aria-hidden />
        {t("requestMaterials")}
      </Button>
      {open && data ? (
        <RequestSheet
          projectId={projectId}
          editing={null}
          materials={data.materials}
          rows={data.rows}
          search={search}
          onClose={() => setOpen(false)}
          onDone={(queued) => {
            toast.success(queued ? tf("queued") : ts("requested"));
            setOpen(false);
            onSent();
          }}
        />
      ) : null}
    </>
  );
}

export function FieldReport({ userId, projectId, workDate }: { userId: string; projectId: string; workDate?: string }) {
  const t = useTranslations("field.report");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const tr = useTranslations("reports.requestStatuses");
  const router = useRouter();
  const refusal = useRefusalText();
  const [version, setVersion] = useState(0);
  const q = new URLSearchParams({ projectId, ...(workDate ? { workDate } : {}) });
  const read = useCachedRead<Draft>(
    `report:${userId}:${projectId}:${workDate ?? "today"}`,
    `/api/v1/field/reports/draft?${q}`,
    version,
  );
  const d = read.data ? draftView(read.data, workDate, read.kept) : null;
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState("");
  const [problems, setProblems] = useState("");
  const [tomorrow, setTomorrow] = useState("");
  const [workers, setWorkers] = useState("");
  const [incomplete, setIncomplete] = useState(false);
  const [reason, setReason] = useState("");
  // each shot keeps its id, so sending it again replaces it instead of adding a second copy
  const [photos, setPhotos] = useState<(CapturedPhoto & { id: string })[]>([]);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);

  // the form takes the report as the server has it, until the person types: nothing they wrote is ever replaced
  const [touched, setTouched] = useState(false);
  const [filled, setFilled] = useState<Draft["report"]>(null);
  const x = d?.report ?? null;
  if (x && x !== filled && !touched) {
    setFilled(x);
    setSummary(x.summary ?? "");
    setProblems(x.problems ?? "");
    setTomorrow(x.tomorrowNeeds ?? "");
    setWorkers(x.workersCount?.toString() ?? "");
    setIncomplete(x.status === "INCOMPLETE");
    setReason(x.incompleteReason ?? "");
  }
  useEffect(() => void keepPages([location.pathname + location.search]), []);

  if (!d && !read.error) return <Skeleton className="h-64 w-full rounded-3xl" />;
  if (!d)
    return (
      <Card className="space-y-3">
        <InlineError error={read.error ? refusal(read.error) : null} />
        <Button variant="secondary" className="min-h-12 w-full" onClick={read.retry}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
      </Card>
    );
  if (!d.hasSession)
    return (
      <Card className="space-y-3">
        <p className="text-ink-700">{t("noSession")}</p>
        <Button asChild className="min-h-12 w-full">
          <Link href="/field">{t("backToToday")}</Link>
        </Button>
      </Card>
    );

  const reviewed = d.report && (d.report.status === "ACCEPTED" || d.report.status === "REJECTED");
  const closed = reviewed || !d.editable;
  const done = d.tasks.filter((x) => x.status === "DONE");
  const blocked = d.tasks.filter((x) => x.status === "BLOCKED");
  const open = d.tasks.filter((x) => x.status === "TODO" || x.status === "IN_PROGRESS");

  const submit = async () => {
    setError(null);
    if (incomplete && reason.trim().length < 3) return setError(te("INCOMPLETE_REASON"));
    setBusy(true);
    const label = `${t("title")} — ${d.project.name}`;
    const r = await sendWrite([
      ...photos.map((p) => mediaStep(d.project.id, p.blob, label, "PHOTO", p.id, p)),
      {
        url: "/api/v1/field/reports",
        body: {
          projectId: d.project.id,
          workDate: d.workDate,
          summary: summary.trim() || null,
          problems: problems.trim() || null,
          tomorrowNeeds: tomorrow.trim() || null,
          workersCount: workers.trim() ? Number(workers) : null,
          incomplete,
          incompleteReason: incomplete ? reason.trim() : null,
          photoMutationIds: photos.map((p) => p.id),
        },
        label,
      },
    ]);
    setBusy(false);
    // refused: stay here with everything that was written and shot
    if (r.state === "refused") return setError(refusal(r));
    toast.success(r.state === "queued" ? t("queued") : t("sent"));
    router.push("/field");
  };

  return (
    <div className="space-y-4">
      <KeptNotice read={read} />
      <Card className="space-y-1">
        <p className="text-sm text-ink-500">{t("site")}</p>
        <p className="font-medium text-ink-900">{d.project.name}</p>
        <p className="text-sm text-ink-500">
          <DateText value={d.workDate} />
        </p>
        {d.report ? (
          <StatusChip
            tone={d.report.status === "REJECTED" ? "danger" : d.report.status === "MISSING" ? "warning" : "success"}
          >
            {t(`statuses.${d.report.status}`)}
          </StatusChip>
        ) : null}
        {d.report?.status === "REJECTED" && d.report.reviewComment ? (
          <p className="text-sm text-danger-600">{t("rejectedBecause", { comment: d.report.reviewComment })}</p>
        ) : null}
        {d.report?.status === "MISSING" || d.report?.isLate ? (
          <p className="text-sm text-warning-700">{t("late")}</p>
        ) : null}
      </Card>

      <Card className="space-y-3">
        {d.tasks.length === 0 ? <p className="text-sm text-ink-500">{t("noTasks")}</p> : null}
        {(
          [
            ["doneTasks", done],
            ["blockedTasks", blocked],
            ["openTasks", open],
          ] as const
        ).map(([k, list]) =>
          list.length ? (
            <div key={k}>
              <p className="text-sm font-medium text-ink-700">
                {t(k)} ({list.length})
              </p>
              <ul className="mt-1 space-y-1 text-sm text-ink-700">
                {list.map((x) => (
                  <li key={x.id}>
                    {x.title} <UrgentChip priority={x.priority} />
                    {x.doneQty ? <span className="ms-1 text-ink-500">· {formatQty(x.doneQty)}</span> : null}
                    {x.blockedReason ? <span className="ms-1 text-warning-700">· {x.blockedReason}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
      </Card>

      <Card className="space-y-2">
        <p className="text-sm font-medium text-ink-700">{t("issued")}</p>
        {d.issued.length === 0 ? (
          <p className="text-sm text-ink-500">{t("noIssued")}</p>
        ) : (
          <ul className="space-y-1 text-sm text-ink-700">
            {d.issued.map((m) => (
              <li key={m.id}>
                {m.material} · <bdi className="tabular">{formatQty(m.qty)}</bdi> {m.unit}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="space-y-2">
        <p className="text-sm font-medium text-ink-700">{t("requests")}</p>
        {d.requests.length === 0 ? (
          <p className="text-sm text-ink-500">{t("noRequests")}</p>
        ) : (
          <ul className="space-y-2 text-sm text-ink-700">
            {d.requests.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-1">
                  {q.lines.map((l) => `${l.material} ${formatQty(l.qty)} ${l.unit}`).join(" + ")}
                </span>
                <StatusChip tone={q.status === "PENDING" ? "warning" : "neutral"}>{tr(q.status)}</StatusChip>
              </li>
            ))}
          </ul>
        )}
        {closed ? null : (
          <RequestMaterials
            projectId={d.project.id}
            // only the list is refreshed: what the engineer has typed stays as it is
            onSent={() => setVersion((n) => n + 1)}
          />
        )}
      </Card>

      {closed ? (
        <Card className="space-y-1">
          <p className="text-sm text-ink-700">{reviewed ? t("reviewed") : t("tooOld")}</p>
          {d.report?.status === "REJECTED" ? <p className="text-sm text-ink-700">{t("rejectedNext")}</p> : null}
        </Card>
      ) : (
        <Card className="space-y-4" onChange={() => setTouched(true)}>
          <Field id="rp-summary" label={t("summary")}>
            <Textarea
              id="rp-summary"
              rows={3}
              maxLength={4000}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </Field>
          <Field id="rp-problems" label={t("problems")}>
            <Textarea
              id="rp-problems"
              rows={2}
              maxLength={2000}
              value={problems}
              onChange={(e) => setProblems(e.target.value)}
            />
          </Field>
          <Field id="rp-tomorrow" label={t("tomorrow")}>
            <Textarea
              id="rp-tomorrow"
              rows={2}
              maxLength={2000}
              value={tomorrow}
              onChange={(e) => setTomorrow(e.target.value)}
            />
          </Field>
          <Field id="rp-workers" label={t("workers")}>
            <Input
              id="rp-workers"
              inputMode="numeric"
              dir="ltr"
              className="max-w-32"
              value={workers}
              onChange={(e) => setWorkers(e.target.value.replace(/[^0-9]/g, ""))}
            />
          </Field>
          <label className="flex min-h-12 items-center gap-3">
            <Checkbox checked={incomplete} onChange={(e) => setIncomplete(e.target.checked)} />
            <span className="text-ink-900">{t("incomplete")}</span>
          </label>
          {incomplete ? (
            <Field id="rp-reason" label={t("incompleteReason")}>
              <Textarea
                id="rp-reason"
                rows={2}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          ) : null}
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink-700">{t("photos")}</p>
            {photos.length ? (
              <ul className="grid grid-cols-3 gap-2">
                {photos.map((p, k) => (
                  <li key={p.url} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
                    <img src={p.url} alt="" className="aspect-square w-full rounded-xl object-cover" />
                    <button
                      type="button"
                      aria-label={`${tc("remove")} ${k + 1}`}
                      onClick={() => setPhotos((xs) => xs.filter((x) => x !== p))}
                      className="absolute end-1 top-1 grid size-12 place-items-center rounded-full bg-ink-950/70 text-cream"
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {camera ? (
              <CameraCapture
                facing="environment"
                stamp={d.project.code}
                label={t("addPhoto")}
                onCapture={(p) => (setPhotos((xs) => [...xs, { ...p, id: crypto.randomUUID() }]), setCamera(false))}
              />
            ) : (
              <Button variant="secondary" size="lg" className="h-12 w-full" onClick={() => setCamera(true)}>
                <Camera aria-hidden />
                {t("addPhoto")}
              </Button>
            )}
          </div>
          <InlineError error={error} />
          <Button size="lg" className="h-14 w-full text-base" loading={busy} onClick={submit}>
            <Send aria-hidden className="rtl:-scale-x-100" />
            {d.report && d.report.status !== "MISSING" ? t("update") : t("send")}
          </Button>
          {d.open ? <p className="text-center text-sm text-ink-500">{t("checkoutHint")}</p> : null}
        </Card>
      )}
    </div>
  );
}
