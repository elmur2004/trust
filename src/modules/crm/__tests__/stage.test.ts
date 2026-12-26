import { describe, expect, it } from "vitest";
import { canAutoAdvance, canManualMove, PIPELINE, type Stage, projectStageOf } from "../stage";

describe("client stage rules", () => {
  it.each([
    ["LEAD", "VISIT", true],
    ["LEAD", "ESTIMATE", true],
    ["VISIT", "QUOTATION", true],
    ["QUOTATION", "VISIT", false], // never backwards
    ["CONTRACT", "ESTIMATE", false],
    ["ESTIMATE", "ESTIMATE", false],
    ["LOST", "VISIT", false], // LOST is sticky for events
    ["LOST", "CONTRACT", false],
    ["CONTRACT", "EXECUTION", true],
    ["EXECUTION", "HANDOVER", true],
  ] as [Stage, Stage, boolean][])("auto %s → %s = %s", (from, to, ok) => {
    expect(canAutoAdvance(from, to)).toBe(ok);
  });

  it("manual moves: any pipeline move up to CONTRACT, backwards allowed", () => {
    const manual: Stage[] = ["LEAD", "VISIT", "QUOTATION", "ESTIMATE", "CONTRACT"];
    for (const a of manual) for (const b of manual) if (a !== b) expect(canManualMove(a, b)).toEqual({ ok: true });
  });

  it("project-driven stages cannot be dragged into, and a project client only goes to LOST", () => {
    expect(canManualMove("CONTRACT", "EXECUTION")).toEqual({ ok: false, code: "STAGE_PROJECT_DRIVEN" });
    expect(canManualMove("EXECUTION", "HANDOVER")).toEqual({ ok: false, code: "STAGE_PROJECT_DRIVEN" });
    expect(canManualMove("EXECUTION", "CONTRACT")).toEqual({ ok: false, code: "STAGE_FROM_PROJECT" });
    expect(canManualMove("EXECUTION", "LOST", { lostReason: "OTHER" })).toEqual({ ok: true });
  });

  it("LOST needs a reason; reopening from LOST picks a stage", () => {
    expect(canManualMove("QUOTATION", "LOST")).toEqual({ ok: false, code: "LOST_REASON_REQUIRED" });
    expect(canManualMove("QUOTATION", "LOST", { lostReason: "PRICE" })).toEqual({ ok: true });
    expect(canManualMove("LOST", "VISIT")).toEqual({ ok: true });
    expect(canManualMove("LEAD", "LEAD")).toEqual({ ok: false, code: "STAGE_SAME" });
    expect(PIPELINE).toHaveLength(7);
  });
});

describe("a LOST put by mistake on a client with a project", () => {
  it("goes back to where the project puts them, and only there", () => {
    expect(projectStageOf(["PLANNED", "CANCELLED"])).toBeNull();
    expect(projectStageOf(["HANDED_OVER", "ON_HOLD"])).toBe("EXECUTION");
    expect(projectStageOf(["CLOSED"])).toBe("HANDOVER");
    expect(canManualMove("LOST", "EXECUTION", { projectStage: "EXECUTION" }).ok).toBe(true);
    expect(canManualMove("LOST", "HANDOVER", { projectStage: "EXECUTION" }).ok).toBe(false);
    expect(canManualMove("CONTRACT", "EXECUTION", { projectStage: "EXECUTION" }).ok).toBe(false);
  });
});
