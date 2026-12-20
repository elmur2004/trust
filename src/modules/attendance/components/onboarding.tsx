"use client";
import { Bell, Camera, CheckCircle2, Circle, MapPin, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { api, ensureDeviceId, postJson } from "@/field/device";

type State = "unknown" | "ok" | "denied";

const urlBase64ToUint8Array = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

function Step({
  icon: Icon,
  title,
  body,
  state,
  action,
  onClick,
  deniedLabel,
  doneLabel,
}: {
  icon: typeof MapPin;
  title: string;
  body: string;
  state: State | "info";
  action?: string;
  onClick?: () => void;
  deniedLabel: string;
  doneLabel: string;
}) {
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-ink-200 p-4">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-gold-700" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink-900">{title}</p>
        <p className="text-sm text-ink-500">{body}</p>
        {state === "denied" ? <p className="mt-1 text-sm text-danger-600">{deniedLabel}</p> : null}
        {action && state !== "ok" ? (
          <Button size="sm" variant="tonal" className="mt-2 min-h-11" onClick={onClick}>
            {action}
          </Button>
        ) : null}
      </div>
      {state === "ok" ? (
        <CheckCircle2 aria-label={doneLabel} className="size-5 text-success-600" />
      ) : state !== "info" ? (
        <Circle aria-hidden className="size-5 text-ink-300" />
      ) : null}
    </li>
  );
}

/** First-login walkthrough: location → camera → add to home screen → notifications → test notification. */
export function Onboarding() {
  const t = useTranslations("field.onboarding");
  const [geo, setGeo] = useState<State>("unknown");
  const [cam, setCam] = useState<State>("unknown");
  const [push, setPush] = useState<State>("unknown");
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as { standalone?: boolean }).standalone === true;
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const perm = typeof Notification !== "undefined" ? Notification.permission : "default";
    queueMicrotask(() => {
      setInstalled(standalone);
      setIos(isIos);
      if (perm === "granted") setPush("ok");
      else if (perm === "denied") setPush("denied");
    });
    void ensureDeviceId();
  }, []);

  const askGeo = () =>
    navigator.geolocation.getCurrentPosition(
      () => setGeo("ok"),
      () => setGeo("denied"),
      { enableHighAccuracy: true, timeout: 15000 },
    );

  const askCam = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true });
      s.getTracks().forEach((tr) => tr.stop());
      setCam("ok");
    } catch {
      setCam("denied");
    }
  };

  const askPush = async () => {
    setError(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setError(t("pushUnsupported"));
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setPush("denied");
      const key = await api<{ publicKey: string | null }>("/api/v1/field/push/key");
      if (!key.ok || !key.data.publicKey) return setError(t("pushNotConfigured"));
      const reg =
        (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key.data.publicKey),
      });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const r = await postJson("/api/v1/field/push/subscribe", { ...json, deviceId: await ensureDeviceId() });
      setPush(r.ok ? "ok" : "denied");
    } catch {
      setPush("denied");
    }
  };

  const test = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg)
      await reg.showNotification(t("testTitle"), {
        body: t("testBody"),
        lang: "ar",
        dir: "rtl",
        icon: "/brand/icon-192.png",
      });
    else setError(t("pushUnsupported"));
  };

  return (
    <Card>
      <ol className="space-y-3">
        <Step
          deniedLabel={t("denied")}
          doneLabel={t("done")}
          icon={MapPin}
          title={t("location")}
          body={t("locationBody")}
          state={geo}
          action={t("allow")}
          onClick={askGeo}
        />
        <Step
          deniedLabel={t("denied")}
          doneLabel={t("done")}
          icon={Camera}
          title={t("camera")}
          body={t("cameraBody")}
          state={cam}
          action={t("allow")}
          onClick={askCam}
        />
        <Step
          deniedLabel={t("denied")}
          doneLabel={t("done")}
          icon={Smartphone}
          title={t("install")}
          body={ios ? t("installIos") : t("installAndroid")}
          state={installed ? "ok" : "info"}
        />
        <Step
          deniedLabel={t("denied")}
          doneLabel={t("done")}
          icon={Bell}
          title={t("notifications")}
          body={ios && !installed ? t("notificationsIos") : t("notificationsBody")}
          state={push}
          action={t("allow")}
          onClick={askPush}
        />
      </ol>
      <InlineError error={error} />
      <Button variant="secondary" size="lg" className="mt-4 h-12 w-full" disabled={push !== "ok"} onClick={test}>
        {t("test")}
      </Button>
    </Card>
  );
}
