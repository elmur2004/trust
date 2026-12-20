"use client";
/**
 * Field daily report (docs/modules/07 "Daily report"): prefilled with the day's tasks and the materials issued,
 * "مالحقتش" with a reason, optional photos. Sent through the outbox; written before check-out (phase 6).
 */
import { Camera, RotateCcw, Send, Trash2 } from "lucide-react";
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
import { api } from "@/field/device";
import { enqueue, flush } from "@/field/outbox/outbox";
import { queuePhoto } from "@/field/photos";
import { formatQty } from "@/lib/money";

type Draft = {
  project: { id: string; name: string; code: string };
  workDate: string;
  hasSession: boolean;
  open: boolean;
  tasks: {
    id: string;
    title: string;
    status: string;
    blockedReason: string | null;
    doneQty: string | null;
    photos: number;
  }[];
  issued: { id: string; material: string; qty: string; unit: string }[];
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

export function FieldReport({ projectId, workDate }: { projectId: string; workDate?: string }) {
  const t = useTranslations("field.report");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [d, setD] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [summary, setSummary] = useState("");
  const [problems, setProblems] = useState("");
  const [tomorrow, setTomorrow] = useState("");
  const [workers, setWorkers] = useState("");
  const [incomplete, setIncomplete] = useState(false);
  const [reason, setReason] = useState("");
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ projectId, ...(workDate ? { workDate } : {}) });
    void api<Draft>(`/api/v1/field/reports/draft?${q}`).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.code === "OFFLINE" ? te("OFFLINE") : te.has(r.code) ? te(r.code) : te("INTERNAL"));
      setD(r.data);
      setError(null);
      const x = r.data.report;
      if (x) {
        setSummary(x.summary ?? "");
        setProblems(x.problems ?? "");
        setTomorrow(x.tomorrowNeeds ?? "");
        setWorkers(x.workersCount?.toString() ?? "");
        setIncomplete(x.status === "INCOMPLETE");
        setReason(x.incompleteReason ?? "");
      }
    });
    return () => {
      live = false;
    };
  }, [projectId, workDate, te, tick]);

  if (error && !d)
    return (
      <Card className="space-y-3">
        <InlineError error={error} />
        <Button variant="secondary" className="min-h-12 w-full" onClick={() => setTick((n) => n + 1)}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
      </Card>
    );
  if (!d) return <Skeleton className="h-64 w-full rounded-3xl" />;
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
  const done = d.tasks.filter((x) => x.status === "DONE");
  const blocked = d.tasks.filter((x) => x.status === "BLOCKED");
  const open = d.tasks.filter((x) => x.status === "TODO" || x.status === "IN_PROGRESS");

  const submit = async () => {
    setError(null);
    if (incomplete && reason.trim().length < 3) return setError(te("INCOMPLETE_REASON"));
    setBusy(true);
    const label = `${t("title")} — ${d.project.name}`;
    const ids: string[] = [];
    for (const p of photos) ids.push(await queuePhoto(d.project.id, p, label));
    await enqueue({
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
        photoMutationIds: ids,
        clientMutationId: crypto.randomUUID(),
      },
      label,
    });
    const sent = await flush();
    setBusy(false);
    toast.success(navigator.onLine === false || sent === 0 ? t("queued") : t("sent"));
    router.push("/field");
  };

  return (
    <div className="space-y-4">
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
                    {x.title}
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

      {reviewed ? (
        <Card className="space-y-1">
          <p className="text-sm text-ink-700">{t("reviewed")}</p>
          {d.report?.status === "REJECTED" ? <p className="text-sm text-ink-700">{t("rejectedNext")}</p> : null}
        </Card>
      ) : (
        <Card className="space-y-4">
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
                onCapture={(p) => (setPhotos((xs) => [...xs, p]), setCamera(false))}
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
