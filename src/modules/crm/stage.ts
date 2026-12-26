/**
 * Client pipeline rules (docs/modules/04-quotations-crm.md, decisions Q4–Q6 in docs/plans/phase-3.md). Pure.
 * LEAD → VISIT → QUOTATION → ESTIMATE → CONTRACT → EXECUTION → HANDOVER, plus LOST.
 */
export const STAGES = ["LEAD", "VISIT", "QUOTATION", "ESTIMATE", "CONTRACT", "EXECUTION", "HANDOVER", "LOST"] as const;
export type Stage = (typeof STAGES)[number];
export const PIPELINE: Stage[] = ["LEAD", "VISIT", "QUOTATION", "ESTIMATE", "CONTRACT", "EXECUTION", "HANDOVER"];
export const LOST_REASONS = ["PRICE", "NO_REPLY", "COMPETITOR", "POSTPONED", "OTHER"] as const;
export type LostReasonCode = (typeof LOST_REASONS)[number];

const rank = (s: Stage) => PIPELINE.indexOf(s);

/** Events only move a client forward, never out of LOST, never backwards. */
export function canAutoAdvance(from: Stage, to: Stage): boolean {
  if (from === "LOST" || to === "LOST") return false;
  return rank(to) > rank(from);
}

/** Stages that only projects move a client into (project started / handed over). */
export const PROJECT_DRIVEN: ReadonlySet<Stage> = new Set<Stage>(["EXECUTION", "HANDOVER"]);

export type ManualMove =
  | { ok: true }
  | { ok: false; code: "STAGE_PROJECT_DRIVEN" | "STAGE_SAME" | "LOST_REASON_REQUIRED" | "STAGE_FROM_PROJECT" };

/** The stage the client's projects put them in: work running (or paused), else handed over, else none. */
export function projectStageOf(statuses: readonly string[]): "EXECUTION" | "HANDOVER" | null {
  if (statuses.some((s) => s === "ACTIVE" || s === "ON_HOLD")) return "EXECUTION";
  return statuses.some((s) => s === "HANDED_OVER" || s === "CLOSED") ? "HANDOVER" : null;
}

/**
 * Kanban drag: any move between LEAD and CONTRACT (backward too); LOST needs a reason; project stages are automatic,
 * except to take back a LOST put by mistake on a client whose project says where they really are (`projectStage`).
 */
export function canManualMove(
  from: Stage,
  to: Stage,
  opts: { lostReason?: LostReasonCode | null; projectStage?: Stage | null } = {},
): ManualMove {
  if (from === to) return { ok: false, code: "STAGE_SAME" };
  if (from === "LOST" && to === opts.projectStage) return { ok: true };
  if (PROJECT_DRIVEN.has(to)) return { ok: false, code: "STAGE_PROJECT_DRIVEN" };
  if (PROJECT_DRIVEN.has(from) && to !== "LOST") return { ok: false, code: "STAGE_FROM_PROJECT" };
  if (to === "LOST" && !opts.lostReason) return { ok: false, code: "LOST_REASON_REQUIRED" };
  return { ok: true };
}
