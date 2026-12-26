"use client";
import { ArrowLeft, Pencil, Plus, Repeat, Trash2, Users, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatQty } from "@/lib/money";
import { dmy } from "@/lib/time";
import {
  bulkAssignAction,
  cancelTaskAction,
  createTaskAction,
  createTemplateAction,
  moveTaskAction,
  setTemplateActiveAction,
  updateTaskAction,
  updateTemplateAction,
} from "../actions";
import type { TaskRow, TemplateRow } from "../repo";
import { UrgentChip } from "./urgent-chip";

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

/**
 * Tasks of one site (or one day). With `options` (the manager, on a running site): edit and carry to tomorrow.
 * `canCancel` stays on a site that is not running.
 */
export function TaskList({
  tasks,
  options,
  canCancel = !!options,
  today,
  showDate,
}: {
  tasks: TaskRow[];
  options: AssignOptions | null;
  canCancel?: boolean;
  today: string;
  showDate?: boolean;
}) {
  const t = useTranslations("tasks");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [cancelling, setCancelling] = useState<TaskRow | null>(null);
  const [editing, setEditing] = useState<TaskRow | null>(null);
  if (tasks.length === 0) return <p className="text-sm text-ink-500">{t("empty")}</p>;
  const move = (task: TaskRow) =>
    run(
      () => moveTaskAction({ taskId: task.id, projectId: task.projectId }),
      () => (toast.success(t("moved")), router.refresh()),
    );
  return (
    <>
      <ul className="divide-y divide-ink-100">
        {tasks.map((task) => {
          const unfinished = task.status !== "DONE" && task.status !== "CANCELLED";
          return (
            <li key={task.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-32">
                  <p className={task.status === "CANCELLED" ? "text-ink-500 line-through" : "font-medium text-ink-900"}>
                    {task.title}
                  </p>
                  {task.description ? (
                    <p className="text-sm whitespace-pre-line text-ink-700">{task.description}</p>
                  ) : null}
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
                    {task.checklist.length
                      ? ` · ${t("checklistCount", {
                          done: task.checklist.filter((c) => c.done).length,
                          total: task.checklist.length,
                        })}`
                      : ""}
                  </p>
                  {task.status === "BLOCKED" && task.blockedReason ? (
                    <p className="text-sm text-warning-700">{task.blockedReason}</p>
                  ) : null}
                  {task.movedTo ? (
                    <p className="text-xs text-ink-500">{t("movedTo", { date: dmy(task.movedTo) })}</p>
                  ) : null}
                </div>
                <span className="flex flex-wrap justify-end gap-1 max-sm:max-w-24">
                  <UrgentChip priority={task.priority} />
                  {task.addedBySelf ? <StatusChip tone="gold">{t("addedBySelf")}</StatusChip> : null}
                  {task.locked ? <StatusChip tone="neutral">{t("locked")}</StatusChip> : null}
                  <StatusChip tone={TONE[task.status]}>{t(`statuses.${task.status}`)}</StatusChip>
                </span>
              </div>
              {(options || (canCancel && !task.locked)) && unfinished && (!task.locked || !task.movedTo) ? (
                <div className="flex flex-wrap items-center justify-end gap-1">
                  {options && !task.movedTo && task.workDate <= today ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      aria-label={`${t("moveTomorrow")}: ${task.title}`}
                      onClick={() => move(task)}
                    >
                      <ArrowLeft aria-hidden className="ltr:rotate-180" />
                      {t("moveTomorrow")}
                    </Button>
                  ) : null}
                  {!task.locked ? (
                    <>
                      {options ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`${t("edit")}: ${task.title}`}
                          onClick={() => setEditing(task)}
                        >
                          <Pencil aria-hidden />
                        </Button>
                      ) : null}
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`${t("cancel")}: ${task.title}`}
                        onClick={() => setCancelling(task)}
                      >
                        <X aria-hidden />
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {cancelling ? <CancelDialog task={cancelling} onClose={() => setCancelling(null)} /> : null}
      {editing && options ? <EditTaskDialog task={editing} options={options} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

/** Checklist lines as inputs: add, change, remove. */
function ChecklistEditor({ lines, onChange }: { lines: string[]; onChange: (v: string[]) => void }) {
  const t = useTranslations("tasks");
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink-700">{t("checklist")}</legend>
      {lines.map((line, k) => (
        <div key={k} className="flex items-center gap-2">
          <Input
            aria-label={t("checklistLine", { n: k + 1 })}
            maxLength={200}
            value={line}
            autoFocus={line === ""}
            onChange={(e) => onChange(lines.map((x, i) => (i === k ? e.target.value : x)))}
          />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("checklistRemove", { n: k + 1 })}
            onClick={() => onChange(lines.filter((_, i) => i !== k))}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
      {lines.length < 30 ? (
        <Button type="button" size="sm" variant="secondary" onClick={() => onChange([...lines, ""])}>
          <Plus aria-hidden />
          {t("checklistAdd")}
        </Button>
      ) : null}
    </fieldset>
  );
}

/** What a task and a bulk task share: words, priority, checklist and the photo and client switches. */
interface Wording {
  title: string;
  description: string;
  clientLabel: string;
  clientVisible: boolean;
  priority: string;
  requiresPhoto: boolean;
  checklist: string[];
}

interface TaskForm extends Wording {
  assigneeId: string;
  workDate: string;
  estimateLineId: string;
  contractorId: string;
  expectedQty: string;
}

const emptyWording: Wording = {
  title: "",
  description: "",
  clientLabel: "",
  clientVisible: true,
  priority: "2",
  requiresPhoto: true,
  checklist: [],
};

const wordingInput = (f: Wording) => ({
  title: f.title,
  description: f.description || null,
  clientLabel: f.clientLabel || null,
  clientVisible: f.clientVisible,
  priority: Number(f.priority),
  requiresPhoto: f.requiresPhoto,
  checklist: f.checklist,
});

const taskValues = (f: TaskForm) => ({
  ...wordingInput(f),
  assigneeId: f.assigneeId,
  workDate: f.workDate,
  estimateLineId: f.estimateLineId || null,
  contractorId: f.contractorId || null,
  expectedQty: f.expectedQty || null,
});

function TitleField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = useTranslations("tasks");
  return (
    <Field id={`${id}-title`} label={t("titleLabel")} className="sm:col-span-2">
      <Input
        id={`${id}-title`}
        required
        maxLength={200}
        placeholder={t("titlePlaceholder")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

function WordingFields({
  id,
  f,
  set,
  withClientSwitch = true,
}: {
  id: string;
  f: Wording;
  set: (patch: Partial<Wording>) => void;
  withClientSwitch?: boolean;
}) {
  const t = useTranslations("tasks");
  return (
    <>
      <Field id={`${id}-description`} label={t("description")} className="sm:col-span-2">
        <Textarea
          id={`${id}-description`}
          rows={2}
          maxLength={2000}
          value={f.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <Field id={`${id}-priority`} label={t("priority")}>
        <NativeSelect id={`${id}-priority`} value={f.priority} onChange={(e) => set({ priority: e.target.value })}>
          {["1", "2", "3"].map((p) => (
            <option key={p} value={p}>
              {t(`priorities.${p}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id={`${id}-client`} label={t("clientLabel")} hint={t("clientLabelHint")} className="sm:col-span-2">
        <Input
          id={`${id}-client`}
          maxLength={200}
          value={f.clientLabel}
          onChange={(e) => set({ clientLabel: e.target.value })}
        />
      </Field>
      <div className="sm:col-span-2">
        <ChecklistEditor lines={f.checklist} onChange={(checklist) => set({ checklist })} />
      </div>
      {withClientSwitch ? (
        <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
          <Checkbox checked={f.clientVisible} onChange={(e) => set({ clientVisible: e.target.checked })} />
          <span className="text-sm text-ink-900">{t("clientVisible")}</span>
        </label>
      ) : null}
      <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
        <Checkbox checked={f.requiresPhoto} onChange={(e) => set({ requiresPhoto: e.target.checked })} />
        <span className="text-sm text-ink-900">{t("requiresPhoto")}</span>
      </label>
    </>
  );
}

function TaskFields({
  id,
  f,
  set,
  options,
}: {
  id: string;
  f: TaskForm;
  set: (patch: Partial<TaskForm>) => void;
  options: AssignOptions;
}) {
  const t = useTranslations("tasks");
  const line = options.lines.find((l) => l.id === f.estimateLineId);
  return (
    <>
      <TitleField id={id} value={f.title} onChange={(title) => set({ title })} />
      <Field id={`${id}-assignee`} label={t("assignee")}>
        <NativeSelect id={`${id}-assignee`} value={f.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
          {options.assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id={`${id}-date`} label={t("date")}>
        <DateInput id={`${id}-date`} required value={f.workDate} onValueChange={(workDate) => set({ workDate })} />
      </Field>
      <Field id={`${id}-line`} label={t("line")}>
        <NativeSelect
          id={`${id}-line`}
          value={f.estimateLineId}
          onChange={(e) => set({ estimateLineId: e.target.value })}
        >
          <option value="">{t("none")}</option>
          {options.lines.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id={`${id}-qty`} label={line?.unit ? `${t("expectedQty")} (${line.unit})` : t("expectedQty")}>
        <Input
          id={`${id}-qty`}
          inputMode="decimal"
          dir="ltr"
          value={f.expectedQty}
          onChange={(e) => set({ expectedQty: e.target.value })}
        />
      </Field>
      <Field id={`${id}-contractor`} label={t("contractor")}>
        <NativeSelect
          id={`${id}-contractor`}
          value={f.contractorId}
          onChange={(e) => set({ contractorId: e.target.value })}
        >
          <option value="">{t("none")}</option>
          {options.contractors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.trade}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <WordingFields id={id} f={f} set={set} />
    </>
  );
}

function FormButtons({
  submit,
  pending,
  error,
  onClose,
}: {
  submit: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
}) {
  const tc = useTranslations("common");
  return (
    <>
      <div className="sm:col-span-2">
        <InlineError error={error} />
      </div>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          {tc("cancel")}
        </Button>
        <Button type="submit" loading={pending}>
          {submit}
        </Button>
      </div>
    </>
  );
}

function EditTaskDialog({ task, options, onClose }: { task: TaskRow; options: AssignOptions; onClose: () => void }) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [f, setF] = useState<TaskForm>({
    title: task.title,
    description: task.description ?? "",
    clientLabel: task.clientLabel ?? "",
    clientVisible: task.clientVisible,
    priority: String(task.priority),
    requiresPhoto: task.requiresPhoto,
    checklist: task.checklist.map((c) => c.text),
    assigneeId: task.assignee.id,
    workDate: task.workDate,
    estimateLineId: task.estimateLineId ?? "",
    contractorId: task.contractorId ?? "",
    expectedQty: task.expectedQty ?? "",
  });
  // the current person, line and contractor stay selectable even when they left the lists since
  const all: AssignOptions = {
    assignees: options.assignees.some((a) => a.id === task.assignee.id)
      ? options.assignees
      : [task.assignee, ...options.assignees],
    lines:
      task.estimateLineId && !options.lines.some((l) => l.id === task.estimateLineId)
        ? [{ id: task.estimateLineId, label: task.lineLabel ?? "", qty: "", unit: task.unit }, ...options.lines]
        : options.lines,
    contractors:
      task.contractorId && !options.contractors.some((c) => c.id === task.contractorId)
        ? [{ id: task.contractorId, name: task.contractor ?? "", trade: "" }, ...options.contractors]
        : options.contractors,
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")} className="max-w-lg">
        <DialogTitle>{t("edit")}</DialogTitle>
        <DialogDescription>{task.title}</DialogDescription>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => updateTaskAction({ taskId: task.id, projectId: task.projectId, ...taskValues(f) }),
              () => (toast.success(t("saved")), onClose(), router.refresh()),
              { inline: true },
            );
          }}
        >
          <TaskFields id="et" f={f} set={(p) => setF((x) => ({ ...x, ...p }))} options={all} />
          <FormButtons submit={t("save")} pending={pending} error={error} onClose={onClose} />
        </form>
      </DialogContent>
    </Dialog>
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
  const empty = (): TaskForm => ({
    ...emptyWording,
    assigneeId: options.assignees[0]?.id ?? "",
    workDate,
    estimateLineId: "",
    contractorId: "",
    expectedQty: "",
  });
  const [f, setF] = useState<TaskForm>(empty);
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => (setF(empty()), setError(null), setOpen(true))}>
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
                  () => createTaskAction({ projectId, ...taskValues(f) }),
                  () => (toast.success(t("created")), setOpen(false), router.refresh()),
                  { inline: true },
                );
              }}
            >
              <TaskFields id="nt" f={f} set={(p) => setF((x) => ({ ...x, ...p }))} options={options} />
              <FormButtons submit={t("create")} pending={pending} error={error} onClose={() => setOpen(false)} />
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface BulkSite {
  id: string;
  name: string;
  assignees: { id: string; name: string }[];
}

/** One task for several sites at once: pick (site, engineer) pairs; a refused pair is listed with its reason. */
export function BulkAssignButton({ sites, workDate }: { sites: BulkSite[]; workDate: string }) {
  const t = useTranslations("tasks.bulk");
  const tt = useTranslations("tasks");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, error, setError } = useActionRunner();
  const [f, setF] = useState<Wording>(emptyWording);
  const [date, setDate] = useState(workDate);
  const [picked, setPicked] = useState<string[]>([]);
  const [refused, setRefused] = useState<{ pair: string; code: string }[]>([]);
  const set = (p: Partial<Wording>) => setF((x) => ({ ...x, ...p }));
  const label = (key: string) => {
    const [projectId, assigneeId] = key.split("|");
    const site = sites.find((s) => s.id === projectId);
    return `${site?.name ?? ""} · ${site?.assignees.find((a) => a.id === assigneeId)?.name ?? ""}`;
  };
  const start = () => (
    setF(emptyWording),
    setDate(workDate),
    setPicked([]),
    setRefused([]),
    setError(null),
    setOpen(true)
  );
  return (
    <>
      <Button size="sm" onClick={start}>
        <Users aria-hidden />
        {t("button")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="max-w-lg">
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (picked.length === 0) return setError(t("pick"));
              setRefused([]);
              run(
                () =>
                  bulkAssignAction({
                    ...wordingInput(f),
                    workDate: date,
                    targets: picked.map((k) => {
                      const [projectId, assigneeId] = k.split("|");
                      return { projectId: projectId!, assigneeId: assigneeId! };
                    }),
                  }),
                (r) => {
                  if (r.taskIds.length) toast.success(t("added", { n: r.taskIds.length }));
                  router.refresh();
                  if (r.refused.length === 0) return setOpen(false);
                  // keep only the refused pairs picked, so a second send cannot duplicate the added ones
                  const bad = r.refused.map((x) => ({ pair: `${x.projectId}|${x.assigneeId}`, code: x.code }));
                  setRefused(bad);
                  setPicked(bad.map((x) => x.pair));
                },
                { inline: true },
              );
            }}
          >
            <TitleField id="bt" value={f.title} onChange={(title) => set({ title })} />
            <Field id="bt-date" label={tt("date")}>
              <DateInput id="bt-date" required value={date} onValueChange={setDate} />
            </Field>
            <fieldset className="space-y-1 sm:col-span-2">
              <legend className="text-sm font-medium text-ink-700">{t("targets")}</legend>
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-2xl border border-ink-200 p-3">
                {sites.map((s) => (
                  <div key={s.id} role="group" aria-label={s.name}>
                    <p className="text-sm font-medium text-ink-900">{s.name}</p>
                    {s.assignees.length === 0 ? <p className="text-xs text-ink-500">{tt("noEngineer")}</p> : null}
                    {s.assignees.map((a) => {
                      const key = `${s.id}|${a.id}`;
                      return (
                        <label key={key} className="flex min-h-11 items-center gap-2">
                          <Checkbox
                            aria-label={`${s.name} · ${a.name}`}
                            checked={picked.includes(key)}
                            onChange={(e) =>
                              setPicked((xs) => (e.target.checked ? [...xs, key] : xs.filter((x) => x !== key)))
                            }
                          />
                          <span className="text-sm text-ink-900">{a.name}</span>
                        </label>
                      );
                    })}
                  </div>
                ))}
              </div>
            </fieldset>
            <WordingFields id="bt" f={f} set={set} />
            {refused.length ? (
              <div role="alert" className="rounded-2xl bg-warning-50 p-3 text-sm text-warning-700 sm:col-span-2">
                <p className="font-medium">{t("refused")}</p>
                <ul>
                  {refused.map((r) => (
                    <li key={r.pair}>
                      {label(r.pair)}: {te.has(r.code) ? te(r.code) : te("INTERNAL")}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <FormButtons submit={tt("create")} pending={pending} error={error} onClose={() => setOpen(false)} />
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Recurring tasks of a site: add, edit, stop, resume. Each says when it next creates a task. */
export function TemplatesPanel({
  projectId,
  templates,
  assignees,
  canAssign,
  canStop = canAssign,
  running = true,
  today,
}: {
  projectId: string;
  templates: TemplateRow[];
  assignees: { id: string; name: string }[];
  canAssign: boolean;
  /** Stopping a template stays possible on a site that is not running. */
  canStop?: boolean;
  running?: boolean;
  today: string;
}) {
  const t = useTranslations("tasks.templates");
  const tt = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  /** null = closed, "new" = a new template, else the one being edited. */
  const [open, setOpen] = useState<TemplateRow | "new" | null>(null);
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
          <Button size="sm" variant="secondary" wrap onClick={() => setOpen("new")}>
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
              <div className="min-w-0 flex-1 basis-32">
                <p className="font-medium text-ink-900">{x.title}</p>
                <p className="text-xs text-ink-500">
                  {describe(x.recurrence)} · {x.assignee ?? t("everyEngineer")} ·{" "}
                  {x.endsOn
                    ? t("period", { from: dmy(x.startsOn), to: dmy(x.endsOn) })
                    : t("from", { from: dmy(x.startsOn) })}
                  {x.checklist.length ? ` · ${t("lines", { n: x.checklist.length })}` : ""}
                </p>
                <p className="text-xs text-ink-700">
                  {x.nextRun && running ? t("nextRun", { date: dmy(x.nextRun) }) : t("noNextRun")}
                </p>
              </div>
              <UrgentChip priority={x.priority} />
              <StatusChip tone={x.isActive ? "success" : "neutral"}>
                {x.isActive ? t("active") : t("inactive")}
              </StatusChip>
              {canAssign ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${t("edit")}: ${x.title}`}
                  onClick={() => setOpen(x)}
                >
                  <Pencil aria-hidden />
                </Button>
              ) : null}
              {canAssign || (canStop && x.isActive) ? (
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
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent closeLabel={tc("close")} className="max-w-lg">
          <DialogTitle>{open && open !== "new" ? t("edit") : t("new")}</DialogTitle>
          <DialogDescription>{open && open !== "new" ? t("editHint") : tt("templates.hint")}</DialogDescription>
          {open ? (
            <TemplateForm
              key={open === "new" ? "new" : open.id}
              projectId={projectId}
              template={open === "new" ? null : open}
              assignees={assignees}
              today={today}
              onClose={() => setOpen(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TemplateForm({
  projectId,
  template,
  assignees,
  today,
  onClose,
}: {
  projectId: string;
  template: TemplateRow | null;
  assignees: { id: string; name: string }[];
  today: string;
  onClose: () => void;
}) {
  const t = useTranslations("tasks.templates");
  const tt = useTranslations("tasks");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [f, setF] = useState<Wording>(
    template
      ? {
          title: template.title,
          description: template.description ?? "",
          clientLabel: template.clientLabel ?? "",
          clientVisible: true,
          priority: String(template.priority),
          requiresPhoto: template.requiresPhoto,
          checklist: template.checklist,
        }
      : emptyWording,
  );
  const set = (p: Partial<Wording>) => setF((x) => ({ ...x, ...p }));
  const [assigneeId, setAssigneeId] = useState(template?.assigneeId ?? "");
  const weekly = template && template.recurrence !== "DAILY";
  const [mode, setMode] = useState<"DAILY" | "WEEKLY">(weekly ? "WEEKLY" : "DAILY");
  const [days, setDays] = useState<number[]>(weekly ? template.recurrence.slice(7).split(",").map(Number) : []);
  const [startsOn, setStartsOn] = useState(template?.startsOn ?? today);
  const [endsOn, setEndsOn] = useState(template?.endsOn ?? "");
  return (
    <form
      className="mt-4 grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === "WEEKLY" && days.length === 0) return setError(t("pickDays"));
        const values = {
          assigneeId: assigneeId || null,
          title: f.title,
          description: f.description || null,
          clientLabel: f.clientLabel || null,
          priority: Number(f.priority),
          requiresPhoto: f.requiresPhoto,
          checklist: f.checklist,
          recurrence: mode === "DAILY" ? "DAILY" : `WEEKLY:${[...days].sort().join(",")}`,
          startsOn,
          endsOn: endsOn || null,
        };
        run<unknown>(
          () =>
            template
              ? updateTemplateAction({ templateId: template.id, projectId, ...values })
              : createTemplateAction({ projectId, ...values }),
          () => (toast.success(template ? tt("saved") : t("created")), onClose(), router.refresh()),
          { inline: true },
        );
      }}
    >
      <TitleField id="tp" value={f.title} onChange={(title) => set({ title })} />
      <Field id="tp-assignee" label={tt("assignee")} className="sm:col-span-2">
        <NativeSelect id="tp-assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
          <option value="">{t("everyEngineer")}</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <fieldset className="space-y-2 sm:col-span-2">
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
      <Field id="tp-from" label={t("startsOn")}>
        <DateInput id="tp-from" required value={startsOn} onValueChange={setStartsOn} />
      </Field>
      <Field id="tp-to" label={t("endsOn")}>
        <DateInput id="tp-to" value={endsOn} onValueChange={setEndsOn} />
      </Field>
      <WordingFields id="tp" f={f} set={set} withClientSwitch={false} />
      <FormButtons submit={template ? tt("save") : tt("create")} pending={pending} error={error} onClose={onClose} />
    </form>
  );
}
