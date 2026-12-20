"use client";
import { AlertDialog as A } from "radix-ui";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { focusRegion, openerOf, sectionAround, useReturnFocus } from "@/components/ui/return-focus";

export interface ConfirmOptions {
  /** Names the object: "Delete the template «Plumbing»?" */
  title: string;
  /** What happens next, and whether it can be undone. */
  body?: string;
  /** The verb on the confirming button, the same verb the person just pressed. */
  action: string;
  /** Red for actions that remove something. */
  danger?: boolean;
}

/**
 * The confirmed action often removes the row whose button had the focus. The browser would then drop the focus to the
 * top of the page; move it to the surrounding section instead, so the keyboard and screen readers stay in place.
 */
function keepFocusNear({ trigger, around }: { trigger: Element | null; around: HTMLElement | null }) {
  if (!trigger || !around) return;
  const stop = () => (seen.disconnect(), clearTimeout(timer));
  const seen = new MutationObserver(() => {
    if (trigger.isConnected) return;
    stop();
    if (around.isConnected && (!document.activeElement || document.activeElement === document.body))
      focusRegion(around);
  });
  const timer = setTimeout(stop, 10_000);
  seen.observe(document.body, { childList: true, subtree: true });
}

/** Mounted only while open (A.Portal), so it can remember who asked. */
function Panel(props: ComponentProps<typeof A.Content>) {
  return <A.Content {...props} onCloseAutoFocus={useReturnFocus()} />;
}

/**
 * Replaces `window.confirm`: Arabic copy, our own buttons, and focus starts on the safe choice.
 * `const [ask, confirmDialog] = useConfirm()`, render `confirmDialog` once, then `if (await ask({…})) …`.
 */
export function useConfirm(): [ask: (o: ConfirmOptions) => Promise<boolean>, dialog: React.ReactNode] {
  const tc = useTranslations("common");
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  const settle = useRef<((ok: boolean) => void) | null>(null);
  const origin = useRef<{ trigger: Element | null; around: HTMLElement | null }>({ trigger: null, around: null });

  const ask = useCallback((o: ConfirmOptions) => {
    settle.current?.(false);
    const trigger = openerOf(document.activeElement);
    origin.current = { trigger, around: sectionAround(trigger) };
    setOpts(o);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      settle.current = resolve;
    });
  }, []);
  const done = (ok: boolean) => {
    settle.current?.(ok);
    settle.current = null;
    setOpen(false);
    if (ok) keepFocusNear(origin.current);
  };

  const dialog = (
    <A.Root open={open} onOpenChange={(o) => !o && done(false)}>
      <A.Portal>
        <A.Overlay className="fixed inset-0 z-50 bg-ink-950/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Panel
          data-testid="confirm-dialog"
          className="fixed inset-x-0 bottom-0 z-50 rounded-t-card bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-pop focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 sm:inset-x-auto sm:start-1/2 sm:top-1/2 sm:bottom-auto sm:w-[calc(100%-2rem)] sm:max-w-md sm:-translate-y-1/2 sm:rounded-card sm:p-6 sm:ltr:-translate-x-1/2 sm:rtl:translate-x-1/2"
        >
          <A.Title className="font-display text-lg text-balance text-ink-900">{opts?.title}</A.Title>
          {opts?.body ? (
            <A.Description className="mt-2 text-sm text-ink-500">{opts.body}</A.Description>
          ) : (
            <A.Description className="sr-only">{opts?.title}</A.Description>
          )}
          <div className="mt-6 flex gap-2 *:flex-1 sm:justify-end sm:*:flex-none">
            <A.Cancel asChild>
              <Button variant="secondary">{tc("goBack")}</Button>
            </A.Cancel>
            <Button variant={opts?.danger ? "danger" : "primary"} onClick={() => done(true)}>
              {opts?.action}
            </Button>
          </div>
        </Panel>
      </A.Portal>
    </A.Root>
  );
  return [ask, dialog];
}
