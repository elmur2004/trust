"use client";
/**
 * Registers the service worker for the staff app and the portal (the field app does it in FieldRuntime) and moves an
 * existing push subscription to the signed-in user. Production builds only: in dev the unhashed chunks would be cached.
 */
import { useEffect } from "react";
import { resyncPush } from "@/lib/push/client";

export function PushRuntime() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => resyncPush())
      .catch(() => undefined);
  }, []);
  return null;
}
