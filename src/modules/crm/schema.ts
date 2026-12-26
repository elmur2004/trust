import { z } from "zod";
import { normalizeEgyptPhone } from "@/lib/auth/phone";
import { LOST_REASONS, STAGES } from "./stage";

export const zId = z.string().min(1).max(64);
const zOpt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();
const zPhoneReq = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const p = normalizeEgyptPhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "INVALID_PHONE" });
    return p ?? v;
  });
const zPhoneOpt = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const p = normalizeEgyptPhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "INVALID_PHONE" });
    return p;
  })
  .nullish();
const zDateTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)), { message: "INVALID_DATE" });

export const SOURCES = ["facebook", "instagram", "referral", "walk-in", "website", "whatsapp", "other"] as const;
export const ACTIVITY_TYPES = ["call", "note", "whatsapp", "meeting"] as const;

export const clientInput = z.object({
  id: zId.optional(),
  name: z.string().trim().min(2).max(120),
  phone: zPhoneReq,
  phone2: zPhoneOpt,
  email: z
    .string()
    .trim()
    .email()
    .max(120)
    .nullish()
    .or(z.literal("").transform(() => null)),
  regionId: zId.nullish().or(z.literal("").transform(() => null)),
  address: zOpt(300),
  source: z
    .enum(SOURCES)
    .nullish()
    .or(z.literal("").transform(() => null)),
  ownerUserId: zId.nullish().or(z.literal("").transform(() => null)),
  notes: zOpt(2000),
});
export type ClientInput = z.output<typeof clientInput>;

export const moveStageInput = z.object({
  clientId: zId,
  to: z.enum(STAGES),
  lostReasonCode: z.enum(LOST_REASONS).nullish(),
  note: zOpt(500),
  /** client's updatedAt seen by the board (409 on a stale drag). */
  expectedUpdatedAt: z.string().optional(),
});
export type MoveStageInput = z.output<typeof moveStageInput>;

export const nextActionInput = z.object({
  clientId: zId,
  nextAction: zOpt(300),
  nextActionAt: zDateTime.nullish().or(z.literal("").transform(() => null)),
});

export const activityInput = z.object({
  clientId: zId,
  type: z.enum(ACTIVITY_TYPES),
  body: z.string().trim().min(2).max(2000),
});

export const visitInput = z.object({
  id: zId.optional(),
  clientId: zId,
  scheduledAt: zDateTime,
  engineerId: zId.nullish().or(z.literal("").transform(() => null)),
  address: zOpt(300),
  isPaid: z.boolean().default(false),
  /** A pasted map link or coordinates. Left out = keep what is saved; empty = remove the pin. */
  place: zOpt(2000),
  /** What whoever goes should know. Left out = keep. */
  notes: zOpt(1000),
});
export type VisitInput = z.output<typeof visitInput>;

export const completeVisitInput = z.object({
  visitId: zId,
  outcome: z.string().trim().min(2).max(2000),
  clientMutationId: z.string().uuid().optional(),
});
export const cancelVisitInput = z.object({ visitId: zId, reason: z.string().trim().min(3).max(500) });

export const clientFilter = z.object({
  q: z.string().trim().max(100).optional(),
  stage: z.enum(STAGES).optional(),
  ownerUserId: zId.optional(),
  source: z.enum(SOURCES).optional(),
  overdue: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  view: z.enum(["board", "table"]).default("board"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ClientFilter = z.output<typeof clientFilter>;
