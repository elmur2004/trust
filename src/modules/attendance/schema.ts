/** Zod schemas for attendance (field API payloads and staff actions). */
import { z } from "zod";

const id = z.string().min(1).max(64);

export const sampleSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000),
  timestamp: z.number().int().positive(),
});

export const challengeInput = z.object({
  projectId: id,
  kind: z.enum(["CHECK_IN", "CHECK_OUT", "PING"]),
  pingId: id.optional().nullable(),
});

/** JSON part of the multipart check-in / check-out / ping answer. */
export const attemptInput = z.object({
  nonce: z.string().min(16).max(128),
  projectId: id,
  samples: z.array(sampleSchema).min(1).max(10),
  deviceId: id.optional().nullable(),
  clientMutationId: z.string().uuid(),
  capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});
export type AttemptInput = z.infer<typeof attemptInput>;

export const morningInput = z
  .object({
    projectId: id,
    status: z.enum(["RUNNING", "MATERIALS_ON_THE_WAY", "NO_WORK_TODAY"]),
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .transform((v) => (v ? v : null)),
    mediaIds: z.array(id).max(6).optional().default([]),
    mediaRefs: z.array(z.string().uuid()).max(6).optional().default([]),
    clientMutationId: z.string().uuid().optional().nullable(),
    capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
  })
  .refine((v) => v.status !== "NO_WORK_TODAY" || !!v.note, { message: "REASON_REQUIRED", path: ["note"] });
export type MorningInput = z.input<typeof morningInput>;

export const decideExceptionInput = z.object({
  exceptionId: id,
  resolution: z.enum(["CONFIRM", "DISMISS", "LEAVE", "MISSION"]),
  /** Which leave, when an absence is resolved as LEAVE. */
  leaveType: z.enum(["ANNUAL", "SICK", "UNPAID"]).optional(),
  note: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
});

export const closeSessionInput = z.object({ sessionId: id, reason: z.string().trim().min(3).max(500) });

export const deviceInput = z.object({
  label: z.string().trim().max(100).optional().nullable(),
  /** The device ids this phone remembers (one per person who used it). */
  known: z.array(id).max(10).optional(),
});

// ───────────────────────── office ─────────────────────────

const ymd = z.iso.date();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "TIME_FORMAT");
const reason = z.string().trim().min(3).max(500);
/** The longest leave recorded in one go. */
export const MAX_LEAVE_DAYS = 92;

export const addLeaveInput = z
  .object({
    employeeId: id,
    from: ymd,
    to: ymd,
    type: z.enum(["ANNUAL", "SICK", "MISSION", "UNPAID"]),
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .transform((v) => (v ? v : null)),
  })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "LEAVE_RANGE" });
export const deleteLeaveInput = z.object({ leaveId: id });

export const manualDayInput = z
  .object({
    employeeId: id,
    workDate: ymd,
    inTime: hhmm,
    outTime: hhmm
      .optional()
      .nullable()
      .or(z.literal("").transform(() => null)),
    reason,
  })
  .refine((v) => !v.outTime || v.outTime > v.inTime, { path: ["outTime"], message: "MANUAL_TIME_ORDER" });
export const cancelManualInput = z.object({ manualId: id, reason });

export const deviceIdInput = z.object({ deviceId: id });
/** An old device number of an employee whose punches are somebody else's. */
export const releasePunchesInput = z.object({ employeeId: id, ref: z.string().trim().min(1).max(64) });
export const dayInput = z.object({ employeeId: id, workDate: ymd });

const column = z.number().int().min(0).max(200);
/** Which column of a fingerprint export holds what (0-based), when its headers are not recognised. */
export const fingerprintMapping = z
  .object({
    ref: column,
    datetime: column.nullish(),
    date: column.nullish(),
    clock: column.nullish(),
    state: column.nullish(),
  })
  .refine((v) => v.datetime != null || v.date != null, { path: ["date"], message: "FINGERPRINT_COLUMNS" });
export type FingerprintMapping = z.infer<typeof fingerprintMapping>;
