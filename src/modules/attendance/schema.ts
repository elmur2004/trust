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
    clientMutationId: z.string().uuid().optional().nullable(),
    capturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
  })
  .refine((v) => v.status !== "NO_WORK_TODAY" || !!v.note, { message: "REASON_REQUIRED", path: ["note"] });
export type MorningInput = z.input<typeof morningInput>;

export const decideExceptionInput = z.object({
  exceptionId: id,
  resolution: z.enum(["CONFIRM", "DISMISS", "LEAVE", "MISSION"]),
  note: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
});

export const closeSessionInput = z.object({ sessionId: id, reason: z.string().trim().min(3).max(500) });

export const deviceInput = z.object({ label: z.string().trim().max(100).optional().nullable() });

export const pushSubscriptionInput = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(4).max(200) }),
  deviceId: id.optional().nullable(),
});
