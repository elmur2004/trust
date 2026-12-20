"use client";
import { Plus, Repeat, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatQty } from "@/lib/money";
import { cancelTaskAction, createTaskAction, createTemplateAction, setTemplateActiveAction } from "../actions";
import type { TaskRow } from "../repo";

export interface AssignOptions {
  assignees: { id: string; name: string }[];
  lines: { id: string; label: string; qty: string; unit: string | null }[];
  contractors: { id: string; name: string; trade: string }[];
}

const TONE = {
  TODO: "neutral",
  IN_PROGRESS: "info",
  DONE: "success",
  BLOCKED: "warning",
  CANCELLED: "neutral",
} as const;

/** Tasks of one site (or one day); cancel while not reviewed. */
export function TaskList({ tasks, canAssign, showDate }: { tasks: TaskRow[]; canAssign: boolean; showDate?: boolean }) {
  const t = useTranslations("tasks");
  const [cancelling, setCancelling] = useState<TaskRow | null>(null);
  if (tasks.length === 0) return <p className="text-sm text-ink-500">{t("empty")}</p>;
  return (
    <>
      <ul className="divide-y divide-ink-100">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-start gap-x-3 gap-y-1 py-3">
            <div className="min-w-0 flex-1">
              <p className={task.status === "CANCELLED" ? "text-ink-500 line-through" : "font-medium text-ink-900"}>
                {task.title}
              </p>
              <p className="text-xs text-ink-500">
                {showDate ? <DateText value={task.workDate} /> : null}
                {showDate ? " · " : ""}
                {task.assignee.name}
                {task.lineLabel ? ` · ${task.lineLabel}` : ""}
                {task.contractor ? ` · ${task.contractor}` : ""}
                {task.expectedQty
                  ? ` · ${t("expected", { qty: `${formatQty(task.expectedQty)} ${task.unit ?? ""}`.trim() })}`
                  : ""}
                {task.doneQty ? ` · ${t("doneQty", { qty: formatQty(task.doneQty) })}` : ""}
                {task.photos ? ` · ${t("photos", { n: task.photos })}` : ""}
              </p>
              {task.status === "BLOCKED" && task.blockedReason ? (
                <p className="text-sm text-warning-700">{task.blockedReason}</p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-start gap-2">
              <span className="flex flex-wrap justify-end gap-1 max-sm:max-w-24">
                {task.addedBySelf ? <StatusChip tone="gold">{t("addedBySelf")}</StatusChip> : null}
                {task.locked ? <StatusChip tone="neutral">{t("locked")}</StatusChip> : null}
                <StatusChip tone={TONE[task.status]}>{t(`statuses.${task.status}`)}</StatusChip>
              </span>
              {canAssign && !task.locked && task.status !== "DONE" && task.status !== "CANCELLED" ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${t("cancel")}: ${task.title}`}
                  onClick={() => setCancelling(task)}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {cancelling ? <CancelDialog task={cancelling} onClose={() => setCancelling(null)} /> : null}
    </>
  );
}

function CancelDialog({ task, onClose }: { task: TaskRow; onClose: () => void }) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("cancel")}</DialogTitle>
        <DialogDescription>{task.title}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => cancelTaskAction({ taskId: task.id, reason, projectId: task.projectId }),
              () => (toast.success(t("cancelled")), onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          <Field id="tk-cancel" label={t("cancelReason")}>
            <Textarea
              id="tk-cancel"
              rows={2}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("back")}
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "تاسك جديد": one site, one assignee, optional estimate line / contractor / expected quantity. */
export function NewTaskButton({
  projectId,
  siteName,
  workDate,
  options,
}: {
  projectId: string;
  siteName: string;
  workDate: string;
  options: AssignOptions;
}) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, error, setError } = useActionRunner();
  const empty = {
    assigneeId: options.assignees[0]?.id ?? "",
    workDate,
    title: "",
    clientLabel: "",
    clientVisible: true,
    priority: "2",
    estimateLineId: "",
    contractorId: "",
    expectedQty: "",
    requiresPhoto: true,
  };
  const [f, setF] = useState(empty);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const line = options.lines.find((l) => l.id === f.estimateLineId);
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => (setF({ ...empty, workDate }), setError(null), setOpen(true))}
      >
        <Plus aria-hidden />
        {t("newTask")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="max-w-lg">
          <DialogTitle>{t("newTaskIn", { site: siteName })}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
          {options.assignees.length === 0 ? (
            <p className="mt-4 text-sm text-warning-700">{t("noEngineer")}</p>
          ) : (
            <form
              className="mt-4 grid gap-4 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () =>
                    createTaskAction({
                      projectId,
                      assigneeId: f.assigneeId,
                      workDate: f.workDate,
                      title: f.title,
                      clientLabel: f.clientLabel || null,
                      clientVisible: f.clientVisible,
                      priority: Number(f.priority),
                      estimateLineId: f.estimateLineId || null,
                      contractorId: f.contractorId || null,
                      expectedQty: f.expectedQty || null,
                      requiresPhoto: f.requiresPhoto,
                    }),
                  () => (toast.success(t("created")), setOpen(false), router.refresh()),
                  { inline: true },
                );
              }}
            >
              <Field id="nt-title" label={t("titleLabel")} className="sm:col-span-2">
                <Input
                  id="nt-title"
                  required
                  maxLength={200}
                  placeholder={t("titlePlaceholder")}
                  value={f.title}
                  onChange={(e) => set("title", e.target.value)}
                />
              </Field>
              <Field id="nt-assignee" label={t("assignee")}>
                <NativeSelect id="nt-assignee" value={f.assigneeId} onChange={(e) => set("assigneeId", e.target.value)}>
                  {options.assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="nt-date" label={t("date")}>
                <Input
                  id="nt-date"
                  type="date"
                  dir="ltr"
                  required
                  value={f.workDate}
                  onChange={(e) => set("workDate", e.target.value)}
                />
              </Field>
              <Field id="nt-line" label={t("line")}>
                <NativeSelect
                  id="nt-line"
                  value={f.estimateLineId}
                  onChange={(e) => set("estimateLineId", e.target.value)}
                >
                  <option value="">{t("none")}</option>
                  {options.lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="nt-qty" label={line?.unit ? `${t("expectedQty")} (${line.unit})` : t("expectedQty")}>
                <Input
                  id="nt-qty"
                  inputMode="decimal"
                  dir="ltr"
                  value={f.expectedQty}
                  onChange={(e) => set("expectedQty", e.target.value)}
                />
              </Field>
              <Field id="nt-contractor" label={t("contractor")}>
                <NativeSelect
                  id="nt-contractor"
                  value={f.contractorId}
                  onChange={(e) => set("contractorId", e.target.value)}
                >
                  <option value="">{t("none")}</option>
                  {options.contractors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.trade}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="nt-priority" label={t("priority")}>
                <NativeSelect id="nt-priority" value={f.priority} onChange={(e) => set("priority", e.target.value)}>
                  {["1", "2", "3"].map((p) => (
                    <option key={p} value={p}>
                      {t(`priorities.${p}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="nt-client" label={t("clientLabel")} hint={t("clientLabelHint")} className="sm:col-span-2">
                <Input
                  id="nt-client"
                  maxLength={200}
                  value={f.clientLabel}
                  onChange={(e) => set("clientLabel", e.target.value)}
                />
              </Field>
              <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
                <Checkbox checked={f.clientVisible} onChange={(e) => set("clientVisible", e.target.checked)} />
                <span className="text-sm text-ink-900">{t("clientVisible")}</span>
              </label>
              <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
                <Checkbox checked={f.requiresPhoto} onChange={(e) => set("requiresPhoto", e.target.checked)} />
                <span className="text-sm text-ink-900">{t("requiresPhoto")}</span>
              </label>
              <div className="sm:col-span-2">
                <InlineError error={error} />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" loading={pending}>
                  {t("create")}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface TemplateRow {
  id: string;
  title: string;
  recurrence: string;
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
  assignee: string | null;
}

/** Recurring tasks of a site: add, stop, resume. */
export function TemplatesPanel({
  projectId,
  templates,
  assignees,
  canAssign,
  today,
}: {
  projectId: string;
  templates: TemplateRow[];
  assignees: { id: string; name: string }[];
  canAssign: boolean;
  today: string;
}) {
  const t = useTranslations("tasks.templates");
  const tt = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [mode, setMode] = useState<"DAILY" | "WEEKLY">("DAILY");
  const [days, setDays] = useState<number[]>([]);
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState("");
  const describe = (r: string) =>
    r === "DAILY"
      ? t("daily")
      : r
          .slice(7)
          .split(",")
          .map((d) => t(`days.${d}`))
          .join(tc("listSeparator"));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg text-ink-900">{t("title")}</h2>
          <p className="text-sm text-ink-500">{t("hint")}</p>
        </div>
        {canAssign ? (
          <Button size="sm" variant="secondary" onClick={() => (setError(null), setOpen(true))}>
            <Repeat aria-hidden />
            {t("new")}
          </Button>
        ) : null}
      </div>
      {templates.length === 0 ? (
        <p className="text-sm text-ink-500">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {templates.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-900">{x.title}</p>
                <p className="text-xs text-ink-500">
                  {describe(x.recurrence)} · {x.assignee ?? t("everyEngineer")} ·{" "}
                  {x.endsOn ? t("period", { from: x.startsOn, to: x.endsOn }) : t("from", { from: x.startsOn })}
                </p>
              </div>
              <StatusChip tone={x.isActive ? "success" : "neutral"}>
                {x.isActive ? t("active") : t("inactive")}
              </StatusChip>
              {canAssign ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => setTemplateActiveAction({ templateId: x.id, isActive: !x.isActive, projectId }),
                      () => router.refresh(),
                    )
                  }
                >
                  {x.isActive ? t("stop") : t("resume")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("new")}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === "WEEKLY" && days.length === 0) return setError(t("pickDays"));
              run(
                () =>
                  createTemplateAction({
                    projectId,
                    assigneeId: assigneeId || null,
                    title,
                    recurrence: mode === "DAILY" ? "DAILY" : `WEEKLY:${[...days].sort().join(",")}`,
                    startsOn,
                    endsOn: endsOn || null,
                    priority: 2,
                    requiresPhoto: true,
                  }),
                () => (toast.success(t("created")), setOpen(false), setTitle(""), router.refresh()),
                { inline: true },
              );
            }}
          >
            <Field id="tp-title" label={tt("titleLabel")}>
              <Input id="tp-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field id="tp-assignee" label={tt("assignee")}>
              <NativeSelect id="tp-assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">{t("everyEngineer")}</option>
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-ink-700">{t("recurrence")}</legend>
              <div className="flex gap-2">
                {(["DAILY", "WEEKLY"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                    className="min-h-11 rounded-full border border-ink-200 px-4 text-sm aria-pressed:border-ink-950 aria-pressed:bg-ink-950 aria-pressed:text-cream"
                  >
                    {m === "DAILY" ? t("daily") : t("weekly")}
                  </button>
                ))}
              </div>
              {mode === "WEEKLY" ? (
                <div className="flex flex-wrap gap-2">
                  {[6, 0, 1, 2, 3, 4, 5].map((d) => (
                    <label key={d} className="flex min-h-11 items-center gap-2 rounded-full border border-ink-200 px-3">
                      <Checkbox
                        checked={days.includes(d)}
                        onChange={(e) => setDays((xs) => (e.target.checked ? [...xs, d] : xs.filter((x) => x !== d)))}
                      />
                      <span className="text-sm">{t(`days.${d}`)}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <Field id="tp-from" label={t("startsOn")}>
                <Input
                  id="tp-from"
                  type="date"
                  dir="ltr"
                  required
                  value={startsOn}
                  onChange={(e) => setStartsOn(e.target.value)}
                />
              </Field>
              <Field id="tp-to" label={t("endsOn")}>
                <Input id="tp-to" type="date" dir="ltr" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </Field>
            </div>
            <InlineError error={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending}>
                {tt("create")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
