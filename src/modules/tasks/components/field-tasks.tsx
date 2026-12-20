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
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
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
import { api } from "@/field/device";
import { enqueue, flush } from "@/field/outbox/outbox";
import { queuePhoto } from "@/field/photos";
import { formatQty } from "@/lib/money";
import type { TaskRow } from "../repo";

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

export function FieldTasks() {
  const t = useTranslations("field.tasks");
  const ts = useTranslations("tasks.statuses");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const [data, setData] = useState<Today | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [op, setOp] = useState<Op | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  /** Tasks with a change still in the outbox (shown as "في الانتظار" until the server has it). */
  const [pending, setPending] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void api<Today>("/api/v1/field/tasks/today").then((r) => {
      if (!live) return;
      if (r.ok) {
        setData(r.data);
        setError(null);
      } else setError(r.code === "OFFLINE" ? te("OFFLINE") : te.has(r.code) ? te(r.code) : te("INTERNAL"));
    });
    return () => {
      live = false;
    };
  }, [te, tick]);

  const reload = () => setTick((n) => n + 1);

  /** Queue, try to send at once, then refresh (offline: the outbox keeps it and the sheet shows it). */
  const send = async (url: string, body: Record<string, unknown>, label: string, taskId?: string) => {
    await enqueue({ url, body, label });
    const sent = await flush();
    const queued = navigator.onLine === false || sent === 0;
    toast.success(queued ? t("queued") : t("sent"));
    if (taskId) setPending((xs) => (queued ? [...xs, taskId] : xs.filter((x) => x !== taskId)));
    reload();
  };

  const simple = (task: TaskRow, opName: "start" | "reopen") =>
    send(
      `/api/v1/field/tasks/${task.id}`,
      { op: opName, clientMutationId: crypto.randomUUID() },
      `${t(opName)} — ${task.title}`,
      task.id,
    );

  if (error && !data)
    return (
      <Card className="space-y-3">
        <InlineError error={error} />
        <p className="text-sm text-ink-700">{t("offlineSafe")}</p>
        <Button variant="secondary" className="min-h-12 w-full" onClick={reload}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
      </Card>
    );
  if (!data) return <Skeleton className="h-40 w-full rounded-3xl" />;

  return (
    <div className="space-y-4">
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
            {site.report ? <StatusChip tone="success">{t("reportDone")}</StatusChip> : null}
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
                        <StatusChip tone={TONE[task.status]}>{ts(task.status)}</StatusChip>
                        {pending.includes(task.id) ? <StatusChip tone="gold">{t("pending")}</StatusChip> : null}
                      </span>
                    </div>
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
        onClose={() => setOp(null)}
        onDone={(taskId, queued) => (
          setOp(null),
          setPending((xs) => (queued ? [...xs, taskId] : xs.filter((x) => x !== taskId))),
          reload()
        )}
      />
      <AddTaskSheet
        projectId={adding}
        onClose={() => setAdding(null)}
        onDone={() => (setAdding(null), reload())}
        send={send}
      />
    </div>
  );
}

function TaskSheet({
  op,
  onClose,
  onDone,
}: {
  op: Op | null;
  onClose: () => void;
  onDone: (taskId: string, queued: boolean) => void;
}) {
  const t = useTranslations("field.tasks");
  const tc = useTranslations("common");
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [camera, setCamera] = useState(false);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const task = op?.task;

  const reset = () => (setPhotos([]), setCamera(false), setQty(""), setReason(""), setError(null));

  const submit = async () => {
    if (!op || !task) return;
    setError(null);
    if (op.kind === "block") {
      if (reason.trim().length < 3) return setError(t("blockReason"));
      setBusy(true);
      await enqueue({
        url: `/api/v1/field/tasks/${task.id}`,
        body: { op: "block", reason: reason.trim(), clientMutationId: crypto.randomUUID() },
        label: `${t("block")} — ${task.title}`,
      });
    } else {
      if (task.requiresPhoto && task.photos === 0 && photos.length === 0) return setError(t("needPhoto"));
      setBusy(true);
      const ids: string[] = [];
      for (const p of photos) ids.push(await queuePhoto(op.site.projectId, p, `${t("photos")} — ${task.title}`));
      await enqueue({
        url: `/api/v1/field/tasks/${task.id}`,
        body: {
          op: "complete",
          doneQty: qty.trim() ? qty.trim() : null,
          photoMutationIds: ids,
          clientMutationId: crypto.randomUUID(),
        },
        label: `${t("complete")} — ${task.title}`,
      });
    }
    const sent = await flush();
    setBusy(false);
    const queued = navigator.onLine === false || sent === 0;
    toast.success(queued ? t("queued") : t("sent"));
    reset();
    onDone(task.id, queued);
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
                    onCapture={(p) => (setPhotos((xs) => [...xs, p]), setCamera(false))}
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
  send,
}: {
  projectId: string | null;
  onClose: () => void;
  onDone: () => void;
  send: (url: string, body: Record<string, unknown>, label: string) => Promise<void>;
}) {
  const t = useTranslations("field.tasks");
  const tc = useTranslations("common");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={!!projectId} onOpenChange={(o) => (o ? null : (setTitle(""), onClose()))}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{t("addTask")}</SheetTitle>
          <SheetDescription>{t("addTaskTitle")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <Field id="tk-new" label={t("addTaskTitle")}>
            <Input id="tk-new" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        </SheetBody>
        <SheetFooter>
          <Button
            size="lg"
            className="h-14 w-full text-base"
            loading={busy}
            disabled={title.trim().length < 2}
            onClick={async () => {
              setBusy(true);
              await send(
                "/api/v1/field/tasks",
                { projectId, title: title.trim(), clientMutationId: crypto.randomUUID() },
                `${t("addTask")} — ${title.trim()}`,
              );
              setBusy(false);
              setTitle("");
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
