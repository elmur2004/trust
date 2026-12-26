"use client";
/**
 * Field "التاسكات" (docs/modules/07 "Tasks"; phase 6 Q3/Q4): today's tasks per site the engineer is checked in at.
 * Every change goes through the outbox (photos first, then the task op that references them), so a weak signal
 * never loses work.
 */
import { Ban, Camera, Check, ClipboardList, Lock, Play, Plus, RotateCcw, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, Textarea } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";
import { useCachedRead } from "@/field/cache";
import { KeptNotice, useRefusalText } from "@/field/kept-notice";
import type { OutboxItem } from "@/field/outbox/db";
import { watchOutbox } from "@/field/outbox/outbox";
import { keepPages } from "@/field/pages";
import { mediaStep } from "@/field/photos";
import { sendWrite, type Step } from "@/field/send";
import { queuedTaskChanges } from "@/field/views";
import { formatQty } from "@/lib/money";
import { todayCairo } from "@/lib/time";
import type { TaskRow } from "../repo";
import { UrgentChip } from "./urgent-chip";

type Today = {
  workDate: string;
  sites: { projectId: string; name: string; code: string; open: boolean; report: string | null; tasks: TaskRow[] }[];
  waitingElsewhere: number;
};

/** A reviewed day takes no more changes (the server refuses them too). */
const reviewed = (status: string | null) => status === "ACCEPTED" || status === "REJECTED";

const TONE = {
  TODO: "neutral",
  IN_PROGRESS: "info",
  DONE: "success",
  BLOCKED: "warning",
  CANCELLED: "neutral",
} as const;

type Op = { task: TaskRow; site: Today["sites"][number]; kind: "complete" | "block" };

export function FieldTasks({ userId }: { userId: string }) {
  const t = useTranslations("field.tasks");
  const tk = useTranslations("field.kept");
  const ts = useTranslations("tasks.statuses");
  const tc = useTranslations("common");
  const refusal = useRefusalText();
  const [version, setVersion] = useState(0);
  const read = useCachedRead<Today>(`tasks:${userId}`, "/api/v1/field/tasks/today", version);
  const data = read.data;
  const [op, setOp] = useState<Op | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const reload = () => setVersion((n) => n + 1);

  /** What is still on the phone: shown as "في الانتظار" until the server has it, also after closing the app. */
  const [queue, setQueue] = useState<OutboxItem[]>([]);
  useEffect(() => {
    let before = 0;
    return watchOutbox((items) => {
      setQueue(items);
      if (items.length < before) setVersion((n) => n + 1);
      before = items.length;
    });
  }, []);
  useEffect(() => void keepPages(["/field/tasks"]), []);
  const queued = queuedTaskChanges(queue);
  /** Checklist ticks made just now, shown before the list is read again ("taskId:line" → done). */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const lines = (task: TaskRow) =>
    task.checklist.map((c, k) => {
      const key = `${task.id}:${k}`;
      return { ...c, done: ticks[key] ?? queued.ticks[key] ?? c.done };
    });

  /** Send, or keep for later, and say which; a refusal shows the server's reason. */
  const simple = async (task: TaskRow, opName: "start" | "reopen") => {
    const r = await sendWrite([
      { url: `/api/v1/field/tasks/${task.id}`, body: { op: opName }, label: `${t(opName)} — ${task.title}` },
    ]);
    if (r.state === "refused") toast.error(refusal(r));
    else toast.success(r.state === "queued" ? t("queued") : t("sent"));
    reload();
  };

  const toggle = async (task: TaskRow, index: number, done: boolean) => {
    const key = `${task.id}:${index}`;
    setTicks((x) => ({ ...x, [key]: done }));
    const r = await sendWrite([
      {
        url: `/api/v1/field/tasks/${task.id}`,
        body: { op: "check", index, text: task.checklist[index]!.text, done },
        label: `${task.checklist[index]!.text} — ${task.title}`,
      },
    ]);
    if (r.state !== "refused") return;
    setTicks((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== key)));
    toast.error(refusal(r));
    reload();
  };

  if (!data && !read.error) return <Skeleton className="h-40 w-full rounded-3xl" />;
  if (!data)
    return (
      <Card className="space-y-3">
        <InlineError error={read.error ? refusal(read.error) : null} />
        <p className="text-sm text-ink-700">{t("offlineSafe")}</p>
        <Button variant="secondary" className="min-h-12 w-full" onClick={read.retry}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
      </Card>
    );
  // a list kept from another day is not today's
  if (read.kept && data.workDate < todayCairo())
    return (
      <div className="space-y-4">
        <KeptNotice read={read} />
        <Card className="space-y-3">
          <p className="font-medium text-ink-900">
            <DateText value={todayCairo()} />
          </p>
          <p className="text-sm text-ink-700">{tk("tasksOtherDay")}</p>
          <p className="text-sm text-ink-700">{t("offlineSafe")}</p>
          <Button asChild size="lg" className="h-12 w-full">
            <Link href="/field">{t("goCheckIn")}</Link>
          </Button>
        </Card>
      </div>
    );

  return (
    <div className="space-y-4">
      <KeptNotice read={read} />
      {data.sites.length === 0 ? (
        <Card className="space-y-3 text-center">
          <Lock aria-hidden className="mx-auto size-8 text-ink-400" />
          <p className="text-ink-700">{t("locked")}</p>
          {data.waitingElsewhere > 0 ? (
            <p className="text-sm text-ink-500">{t("waitingElsewhere", { n: data.waitingElsewhere })}</p>
          ) : null}
          <Button asChild size="lg" className="h-12 w-full">
            <Link href="/field">{t("goCheckIn")}</Link>
          </Button>
        </Card>
      ) : null}

      {data.sites.map((site) => (
        <section key={site.projectId} aria-labelledby={`site-${site.projectId}`} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id={`site-${site.projectId}`} className="font-display text-lg text-ink-900">
              {site.name}
            </h2>
            {site.report === "REJECTED" ? (
              <Link href={`/field/report?projectId=${site.projectId}`} className="tap-area">
                <StatusChip tone="danger">{t("reportRejected")}</StatusChip>
              </Link>
            ) : site.report === "ACCEPTED" ? (
              <StatusChip tone="success">{t("reportAccepted")}</StatusChip>
            ) : site.report === "MISSING" ? (
              <StatusChip tone="warning">{t("reportMissing")}</StatusChip>
            ) : site.report ? (
              <StatusChip tone="success">{t("reportDone")}</StatusChip>
            ) : null}
          </div>
          {!site.open ? <p className="text-sm text-ink-500">{t("closed")}</p> : null}
          {site.tasks.length === 0 ? (
            <Card>
              <p className="text-sm text-ink-500">{t("empty")}</p>
            </Card>
          ) : (
            <ul className="space-y-3">
              {site.tasks.map((task) => (
                <li key={task.id}>
                  <Card className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-ink-900">{task.title}</p>
                        {task.description ? <p className="mt-1 text-sm text-ink-700">{task.description}</p> : null}
                        <p className="mt-1 text-sm text-ink-700">
                          {task.expectedQty ? (
                            <span>
                              {t("expected", { qty: `${formatQty(task.expectedQty)} ${task.unit ?? ""}`.trim() })}
                            </span>
                          ) : null}{" "}
                          {task.contractor ? (
                            <span className="ms-2">{t("contractor", { name: task.contractor })}</span>
                          ) : null}
                        </p>
                        {task.status === "BLOCKED" && task.blockedReason ? (
                          <p className="mt-1 text-sm text-warning-700">{task.blockedReason}</p>
                        ) : null}
                      </div>
                      <span className="flex flex-col items-end gap-1">
                        <UrgentChip priority={task.priority} />
                        <StatusChip tone={TONE[task.status]}>{ts(task.status)}</StatusChip>
                        {queued.pending.includes(task.id) ? <StatusChip tone="gold">{t("pending")}</StatusChip> : null}
                      </span>
                    </div>
                    {task.checklist.length ? (
                      <div role="group" aria-label={t("checklist")}>
                        <p className="text-xs text-ink-500">
                          {t("checklistCount", {
                            done: lines(task).filter((c) => c.done).length,
                            total: task.checklist.length,
                          })}
                        </p>
                        <ul>
                          {lines(task).map((c, k) => (
                            <li key={k}>
                              <label className="flex min-h-11 items-center gap-3">
                                <Checkbox
                                  checked={c.done}
                                  disabled={
                                    task.locked || !site.open || reviewed(site.report) || task.status === "DONE"
                                  }
                                  onChange={(e) => void toggle(task, k, e.target.checked)}
                                />
                                <span className={c.done ? "text-ink-500 line-through" : "text-ink-900"}>{c.text}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {task.locked || !site.open || reviewed(site.report) ? null : (
                      <div className="flex flex-wrap gap-2">
                        {task.status === "TODO" ? (
                          <Button variant="secondary" className="min-h-12 flex-1" onClick={() => simple(task, "start")}>
                            <Play aria-hidden className="rtl:-scale-x-100" />
                            {t("start")}
                          </Button>
                        ) : null}
                        {task.status !== "DONE" ? (
                          <>
                            <Button className="min-h-12 flex-1" onClick={() => setOp({ task, site, kind: "complete" })}>
                              <Check aria-hidden />
                              {t("complete")}
                            </Button>
                            {task.status !== "BLOCKED" ? (
                              <Button
                                variant="secondary"
                                className="min-h-12"
                                onClick={() => setOp({ task, site, kind: "block" })}
                              >
                                <Ban aria-hidden />
                                {t("block")}
                              </Button>
                            ) : null}
                          </>
                        ) : (
                          <Button variant="ghost" className="min-h-12" onClick={() => simple(task, "reopen")}>
                            <Undo2 aria-hidden className="rtl:-scale-x-100" />
                            {t("reopen")}
                          </Button>
                        )}
                      </div>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )}
          {site.open && !reviewed(site.report) ? (
            <div className="phone-pair gap-2 sm:grid-cols-2">
              <Button asChild variant="secondary" className="min-h-12">
                <Link href={`/field/report?projectId=${site.projectId}`}>
                  <ClipboardList aria-hidden />
                  {t("report")}
                </Link>
              </Button>
              <Button asChild variant="secondary" className="min-h-12">
                <Link href={`/field/photos?projectId=${site.projectId}`}>
                  <Camera aria-hidden />
                  {t("sitePhotos")}
                </Link>
              </Button>
              <Button variant="ghost" className="col-span-full min-h-12" onClick={() => setAdding(site.projectId)}>
                <Plus aria-hidden />
                {t("addTask")}
              </Button>
            </div>
          ) : null}
        </section>
      ))}

      <TaskSheet
        op={op}
        openLines={op ? lines(op.task).filter((c) => !c.done).length : 0}
        onClose={() => setOp(null)}
        onDone={() => (setOp(null), reload())}
      />
      <AddTaskSheet projectId={adding} onClose={() => setAdding(null)} onDone={() => (setAdding(null), reload())} />
    </div>
  );
}

function TaskSheet({
  op,
  openLines,
  onClose,
  onDone,
}: {
  op: Op | null;
  openLines: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("field.tasks");
  const tc = useTranslations("common");
  const refusal = useRefusalText();
  // each shot keeps its id, so sending it again replaces it instead of adding a second copy
  const [photos, setPhotos] = useState<(CapturedPhoto & { id: string })[]>([]);
  const [camera, setCamera] = useState(false);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const task = op?.task;

  const reset = () => (setPhotos([]), setCamera(false), setQty(""), setReason(""), setError(null), setAnyway(false));

  const submit = async () => {
    if (!op || !task) return;
    setError(null);
    const url = `/api/v1/field/tasks/${task.id}`;
    const steps: Step[] = [];
    if (op.kind === "block") {
      if (reason.trim().length < 3) return setError(t("blockReason"));
      steps.push({ url, body: { op: "block", reason: reason.trim() }, label: `${t("block")} — ${task.title}` });
    } else {
      if (task.requiresPhoto && task.photos === 0 && photos.length === 0) return setError(t("needPhoto"));
      if (openLines > 0 && !anyway) return setError(t("confirmOpenLines"));
      const label = `${t("photos")} — ${task.title}`;
      steps.push(...photos.map((p) => mediaStep(op.site.projectId, p.blob, label, "PHOTO", p.id, p)), {
        url,
        body: {
          op: "complete",
          doneQty: qty.trim() ? qty.trim() : null,
          photoMutationIds: photos.map((p) => p.id),
          openChecklistOk: openLines > 0,
        },
        label: `${t("complete")} — ${task.title}`,
      });
    }
    setBusy(true);
    const r = await sendWrite(steps);
    setBusy(false);
    // refused: the sheet stays with what was typed and shot
    if (r.state === "refused") return setError(refusal(r));
    toast.success(r.state === "queued" ? t("queued") : t("sent"));
    reset();
    onDone();
  };

  return (
    <Sheet open={!!op} onOpenChange={(o) => (o ? null : (reset(), onClose()))}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{op ? t(op.kind === "block" ? "block" : "complete") : ""}</SheetTitle>
          <SheetDescription>{task?.title}</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-4">
          {op?.kind === "block" ? (
            <Field id="tk-reason" label={t("blockReason")}>
              <Textarea
                id="tk-reason"
                rows={3}
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          ) : (
            <>
              {openLines > 0 ? (
                <div className="space-y-1 rounded-2xl bg-warning-50 p-3 text-warning-700">
                  <p className="text-sm font-medium">{t("openLines", { n: openLines })}</p>
                  <label className="flex min-h-11 items-center gap-3">
                    <Checkbox checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
                    <span className="text-sm">{t("finishAnyway")}</span>
                  </label>
                </div>
              ) : null}
              {task?.expectedQty || task?.unit ? (
                <Field id="tk-qty" label={task?.unit ? t("doneQtyUnit", { unit: task.unit }) : t("doneQty")}>
                  <Input
                    id="tk-qty"
                    inputMode="decimal"
                    dir="ltr"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </Field>
              ) : null}
              <div className="space-y-2">
                <p className="text-sm font-medium text-ink-700">
                  {t("photos")} · {t("photoCount", { n: photos.length + (task?.photos ?? 0) })}
                </p>
                {photos.length ? (
                  <ul className="grid grid-cols-3 gap-2">
                    {photos.map((p, k) => (
                      <li key={p.url} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
                        <img src={p.url} alt="" className="aspect-square w-full rounded-xl object-cover" />
                        <button
                          type="button"
                          aria-label={t("removePhoto", { n: k + 1 })}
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
                    stamp={op?.site.code ?? ""}
                    label={t("addPhoto")}
                    onCapture={(p) => (setPhotos((xs) => [...xs, { ...p, id: crypto.randomUUID() }]), setCamera(false))}
                  />
                ) : (
                  <Button variant="secondary" size="lg" className="h-12 w-full" onClick={() => setCamera(true)}>
                    <Camera aria-hidden />
                    {photos.length ? t("retake") : t("addPhoto")}
                  </Button>
                )}
              </div>
            </>
          )}
          <InlineError error={error} />
        </SheetBody>
        <SheetFooter>
          <Button size="lg" className="h-14 w-full text-base" loading={busy} onClick={submit}>
            {t("send")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function AddTaskSheet({
  projectId,
  onClose,
  onDone,
}: {
  projectId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("field.tasks");
  const tc = useTranslations("common");
  const refusal = useRefusalText();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reset = () => (setTitle(""), setError(null));
  return (
    <Sheet open={!!projectId} onOpenChange={(o) => (o ? null : (reset(), onClose()))}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{t("addTask")}</SheetTitle>
          <SheetDescription>{t("addTaskTitle")}</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-4">
          <Field id="tk-new" label={t("addTaskTitle")}>
            <Input id="tk-new" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <InlineError error={error} />
        </SheetBody>
        <SheetFooter>
          <Button
            size="lg"
            className="h-14 w-full text-base"
            loading={busy}
            disabled={title.trim().length < 2}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const r = await sendWrite([
                {
                  url: "/api/v1/field/tasks",
                  body: { projectId, title: title.trim() },
                  label: `${t("addTask")} — ${title.trim()}`,
                },
              ]);
              setBusy(false);
              if (r.state === "refused") return setError(refusal(r));
              toast.success(r.state === "queued" ? t("queued") : t("sent"));
              reset();
              onDone();
            }}
          >
            {t("send")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
