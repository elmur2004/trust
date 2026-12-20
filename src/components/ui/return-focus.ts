"use client";
import { useState } from "react";

/** The control that opened a dialog. A menu item is gone by the time the dialog closes, so its menu button stands in. */
export function openerOf(el: Element | null): HTMLElement | null {
  const menu = el?.closest("[role=menu]");
  const from = menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : el;
  return from instanceof HTMLElement && from !== document.body ? from : null;
}

export const sectionAround = (el: Element | null) => el?.closest<HTMLElement>("[role=dialog], section, main") ?? null;

/** Focus for a region that is not a control: where the keyboard lands when the control it was on is gone. */
export function focusRegion(el: HTMLElement | null) {
  const region = el?.isConnected ? el : document.getElementById("main");
  if (!region) return;
  region.tabIndex = -1;
  region.focus({ preventScroll: true });
}

/**
 * Radix gives the focus back to its own `Trigger`. Most of our dialogs are opened by state (a row, a menu item, a
 * shortcut) and have none, so closing them dropped the focus to the top of the page. Call this in the component that
 * mounts when the dialog opens and pass the result as `onCloseAutoFocus`.
 */
export function useReturnFocus(onCloseAutoFocus?: (e: Event) => void) {
  // read while rendering: an `autoFocus` field inside the dialog takes the focus before any effect runs
  const [opener] = useState(() => openerOf(document.activeElement));
  const [around] = useState(() => sectionAround(opener));
  return (e: Event) => {
    onCloseAutoFocus?.(e);
    if (e.defaultPrevented || !opener) return;
    e.preventDefault();
    opener.focus({ preventScroll: true });
    if (document.activeElement !== opener) focusRegion(around);
  };
}
