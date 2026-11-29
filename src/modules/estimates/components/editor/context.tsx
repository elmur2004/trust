"use client";
import { createContext, useContext } from "react";
import type { ActionResult } from "@/lib/actions/define-action";
import type { EditorDto } from "../../repo";

export interface EditorCtx {
  dto: EditorDto;
  /** Runs a mutation that returns the fresh editor DTO (or `{ editor }`) and swaps it in. */
  mutate: <R>(fn: () => Promise<ActionResult<R>>, onOk?: (r: R) => void, opts?: { inline?: boolean }) => void;
  pending: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  editable: boolean;
  internal: boolean;
  contractors: { id: string; name: string }[];
  units: { code: string; nameAr: string }[];
  /** Quick-insert text for a line's client note (setting estimate.materialsNote). */
  materialsNote: string;
}

export const Ctx = createContext<EditorCtx | null>(null);

export function useEditor() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useEditor outside EstimateEditor");
  return c;
}
