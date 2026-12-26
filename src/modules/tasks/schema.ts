/** Zod schemas for tasks, templates and daily reports (staff actions and field API payloads). */
import { z } from "zod";
import { zQty } from "@/lib/money";

const id = z.string().min(1).max(64);
const ymd = z.iso.date();
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const mutation = {
  clientMutationId: z.string().uuid(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
};

/** Checklist lines as typed by the manager; empty ones are dropped. */
const zChecklist = z
  .array(z.string().trim().max(200))
  .max(30)
  .default([])
  .transform((xs) => xs.filter(Boolean));

export const taskInput = z.object({
  projectId: id,
  assigneeId: id,
  workDate: ymd,
  title: text(200),
  clientLabel: optText(200),
  clientVisible: z.boolean().default(true),
  description: optText(2000),
  priority: z.coerce.number().int().min(1).max(3).default(2),
  estimateLineId: id.optional().nullable(),
  contractorId: id.optional().nullable(),
  expectedQty: zQty.optional().nullable(),
  requiresPhoto: z.boolean().default(true),
  checklist: zChecklist,
});
export type TaskInput = z.infer<typeof taskInput>;

/** One task for several sites/engineers at once (the planner's bulk assign). */
export const bulkTaskInput = taskInput.omit({ projectId: true, assigneeId: true }).extend({
  targets: z
    .array(z.object({ projectId: id, assigneeId: id }))
    .min(1)
    .max(50),
});

/** The whole form again (a partial update would silently reset the fields that have defaults). */
export const taskUpdateInput = taskInput.omit({ projectId: true }).extend({ taskId: id });

export const moveTaskInput = z.object({ taskId: id });

export const cancelTaskInput = z.object({ taskId: id, reason: text(500) });

export const templateInput = z.object({
  projectId: id,
  assigneeId: id.optional().nullable(),
  title: text(200),
  clientLabel: optText(200),
  description: optText(2000),
  recurrence: z.string().regex(/^(DAILY|WEEKLY:[0-6](,[0-6])*)$/),
  priority: z.coerce.number().int().min(1).max(3).default(2),
  requiresPhoto: z.boolean().default(true),
  startsOn: ymd,
  endsOn: ymd.optional().nullable(),
  checklist: zChecklist,
});

export const templateUpdateInput = templateInput.omit({ projectId: true }).extend({ templateId: id });

// ───────── field ─────────

export const fieldTaskOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("start"), ...mutation }),
  z.object({ op: z.literal("reopen"), ...mutation }),
  z.object({ op: z.literal("block"), reason: text(500), ...mutation }),
  z.object({
    op: z.literal("check"),
    index: z.number().int().min(0).max(29),
    /** The line's words: the manager may have edited the list since the phone read it. */
    text: text(200),
    done: z.boolean(),
    ...mutation,
  }),
  z.object({
    op: z.literal("complete"),
    doneQty: zQty.optional().nullable(),
    /** Photos already uploaded (their own outbox items, sent first): by id or by their clientMutationId. */
    photoIds: z.array(id).max(20).default([]),
    photoMutationIds: z.array(z.string().uuid()).max(20).default([]),
    /** The engineer was warned that checklist lines are still open and finishes anyway. */
    openChecklistOk: z.boolean().default(false),
    ...mutation,
  }),
]);
export type FieldTaskOp = z.infer<typeof fieldTaskOp>;

export const selfTaskInput = z.object({ projectId: id, title: text(200), description: optText(2000), ...mutation });

export const reportInput = z
  .object({
    projectId: id,
    workDate: ymd.optional().nullable(),
    summary: optText(4000),
    problems: optText(2000),
    tomorrowNeeds: optText(2000),
    workersCount: z.coerce.number().int().min(0).max(1000).optional().nullable(),
    incomplete: z.boolean().default(false),
    incompleteReason: optText(1000),
    photoIds: z.array(id).max(30).default([]),
    photoMutationIds: z.array(z.string().uuid()).max(30).default([]),
    ...mutation,
  })
  .superRefine((v, ctx) => {
    if (v.incomplete && !v.incompleteReason)
      ctx.addIssue({ code: "custom", path: ["incompleteReason"], message: "INCOMPLETE_REASON" });
  });
export type ReportInput = z.infer<typeof reportInput>;

export const reviewInput = z
  .object({
    reportId: id,
    decision: z.enum(["ACCEPT", "REJECT"]),
    comment: optText(1000),
    clientNote: optText(500),
  })
  .superRefine((v, ctx) => {
    if (v.decision === "REJECT" && !v.comment)
      ctx.addIssue({ code: "custom", path: ["comment"], message: "REJECT_COMMENT" });
  });

export const bulkAcceptInput = z.object({ reportIds: z.array(id).min(1).max(200) });
