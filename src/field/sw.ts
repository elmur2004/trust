/**
 * Service worker of the whole app: the field PWA, and push for the staff app and the portal (bundled by scripts/build-sw.mjs into public/sw.js). Serwist runtime caching only —
 * Next 16 builds with Turbopack, so the Serwist webpack precache plugin is not used (decision 2026-11-29).
 * - static chunks, fonts and brand assets: cache first;
 * - field pages: network first with a short timeout, falling back to the cached page or /offline;
 * - API calls are never cached (the outbox replays writes; reads come fresh);
 * - web push: "أكد مكانك" pings and approval/notification messages; a click opens the target URL.
 */
/// <reference lib="webworker" />
import { CacheFirst, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from "serwist";

declare const self: ServiceWorkerGlobalScope;
declare const __SW_VERSION__: string;

const serwist = new Serwist({
  precacheEntries: [{ url: "/offline", revision: __SW_VERSION__ }],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  disableDevLogs: true,
  runtimeCaching: [
    { matcher: ({ url }) => url.pathname.startsWith("/api/"), handler: new NetworkOnly() },
    {
      matcher: ({ url }) => url.pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({
        cacheName: "static",
        plugins: [new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 30 * 86400 })],
      }),
    },
    {
      matcher: ({ url }) => url.pathname.startsWith("/fonts/") || url.pathname.startsWith("/brand/"),
      handler: new CacheFirst({ cacheName: "assets", plugins: [new ExpirationPlugin({ maxEntries: 60 })] }),
    },
    {
      // the store opens with ?project=&tab= from a notification: without signal the page kept for /field/store will do
      matcher: ({ request, url }) => request.mode === "navigate" && url.pathname === "/field/store",
      handler: new NetworkFirst({
        cacheName: "field-pages",
        networkTimeoutSeconds: 4,
        matchOptions: { ignoreSearch: true },
        plugins: [new ExpirationPlugin({ maxEntries: 30 })],
      }),
    },
    {
      matcher: ({ request, url }) => request.mode === "navigate" && url.pathname.startsWith("/field"),
      handler: new NetworkFirst({
        cacheName: "field-pages",
        networkTimeoutSeconds: 4,
        plugins: [new ExpirationPlugin({ maxEntries: 30 })],
      }),
    },
  ],
  fallbacks: { entries: [{ url: "/offline", matcher: ({ request }) => request.mode === "navigate" }] },
});

serwist.addEventListeners();

interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
}

self.addEventListener("push", (event) => {
  let data: PushPayload = {};
  try {
    data = (event.data?.json() ?? {}) as PushPayload;
  } catch {
    data = { title: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? "TRUST", {
      body: data.body ?? "",
      tag: data.tag,
      lang: "ar",
      dir: "rtl",
      icon: "/brand/icon-192.png",
      badge: "/brand/icon-192.png",
      requireInteraction: data.requireInteraction ?? false,
      data: { url: data.url ?? "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // only this app's own pages: anything that resolves to another origin opens the reader's home instead ("/" routes
  // by role: dashboard, field or portal)
  const target = new URL((event.notification.data as { url?: string })?.url ?? "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : new URL("/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = all.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        return (open as WindowClient).navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
