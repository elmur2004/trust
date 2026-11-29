"use client";
import { useTranslations } from "next-intl";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "./define-action";

export type ActionFailure = Extract<ActionResult<unknown>, { ok: false }>;

/** Maps a failed action to `errors.<code>` (a zod issue message that is an error code wins). */
export function useErrorText() {
  const t = useTranslations();
  return useCallback(
    (r: ActionFailure) => {
      const fieldCode = Array.isArray(r.details)
        ? (r.details as { message?: string }[]).map((d) => d?.message).find((m) => m && t.has(`errors.${m}`))
        : undefined;
      const code = fieldCode ?? r.code;
      return t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.INTERNAL");
    },
    [t],
  );
}

/**
 * Runs server actions with one pending flag. `inline` mode keeps the error for a dialog/sheet (design §7:
 * errors inline in Arabic); otherwise errors are toasts.
 */
export function useActionRunner() {
  const errorText = useErrorText();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    <R>(fn: () => Promise<ActionResult<R>>, onOk?: (data: R) => void, opts: { inline?: boolean } = {}) =>
      start(async () => {
        setError(null);
        const r = await fn();
        if (r.ok) onOk?.(r.data);
        else if (opts.inline) setError(errorText(r));
        else toast.error(errorText(r));
      }),
    [errorText],
  );

  return { run, pending, error, setError };
}
