"use client";
/**
 * The unread badges of the three apps: one `GET /api/chat/unread` shared by every badge on the screen, re-read on
 * each page change, every 30 s, when the tab comes back and right after a chat is read.
 */
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

export interface UnreadCounts {
  total: number;
  conversations: Record<string, number>;
  projects: Record<string, number>;
}

export const CHAT_READ_EVENT = "trust:chat-read";

const EMPTY: UnreadCounts = { total: 0, conversations: {}, projects: {} };
let counts = EMPTY;
let inFlight = false;
let again = false;
let timer: number | null = null;
const listeners = new Set<() => void>();

async function load() {
  if (inFlight) {
    again = true;
    return;
  }
  inFlight = true;
  try {
    const res = await fetch("/api/chat/unread", { cache: "no-store" });
    const body = (await res.json()) as { ok: boolean; data?: UnreadCounts };
    if (body.ok && body.data) {
      counts = body.data;
      for (const l of listeners) l();
    }
  } catch {
    /* offline: keep the last counts */
  } finally {
    inFlight = false;
    if (again) {
      again = false;
      void load();
    }
  }
}

const onWake = () => {
  if (document.visibilityState === "visible") void load();
};

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (listeners.size === 1) {
    timer = window.setInterval(onWake, 30_000);
    window.addEventListener(CHAT_READ_EVENT, onWake);
    document.addEventListener("visibilitychange", onWake);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size) return;
    if (timer !== null) window.clearInterval(timer);
    window.removeEventListener(CHAT_READ_EVENT, onWake);
    document.removeEventListener("visibilitychange", onWake);
  };
}

export function useUnread(): UnreadCounts {
  const pathname = usePathname();
  const value = useSyncExternalStore(
    subscribe,
    () => counts,
    () => EMPTY,
  );
  useEffect(() => {
    void load();
  }, [pathname]);
  return value;
}
