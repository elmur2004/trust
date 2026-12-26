"use client";
/**
 * The setup screen (first login, and "More" any time): location → camera → add to home screen → notifications → a real
 * test push through the server. Every step shows what this phone says now, not what was pressed last time.
 */
import { Bell, Camera, CheckCircle2, Circle, MapPin, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { ensureDeviceId } from "@/field/device";
import { disablePush, enablePush, resyncPush, sendTestPush } from "@/lib/push/client";
import { askCamera, askLocation, readSetup, setupSeenKey, type SetupState } from "./setup-state";

function Step({
  icon: Icon,
  title,
  body,
  done,
  problem,
  action,
  onClick,
  loading,
  doneLabel,
}: {
  icon: typeof MapPin;
  title: string;
  body: string;
  /** null = the phone can't tell (the home-screen step on Android). */
  done: boolean | null;
  problem?: string | null;
  action?: string;
  onClick?: () => void;
  loading?: boolean;
  doneLabel: string;
}) {
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-ink-200 p-4">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-gold-700" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink-900">{title}</p>
        <p className="text-sm text-ink-500">{body}</p>
        {problem ? <p className="mt-1 text-sm text-danger-600">{problem}</p> : null}
        {action && !done ? (
          <Button size="sm" variant="tonal" className="mt-2 min-h-11" loading={loading} onClick={onClick}>
            {action}
          </Button>
        ) : null}
      </div>
      {done ? (
        <CheckCircle2 aria-label={doneLabel} className="size-5 text-success-600" />
      ) : done === false ? (
        <Circle aria-hidden className="size-5 text-ink-300" />
      ) : null}
    </li>
  );
}

export function Onboarding({ username }: { username: string }) {
  const t = useTranslations("field.onboarding");
  const tn = useTranslations("notifications.device");
  const [state, setState] = useState<SetupState | null>(null);
  const [device, setDevice] = useState({ ios: false, standalone: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testFailed, setTestFailed] = useState(false);

  const refresh = useCallback(async () => setState(await readSetup()), []);

  useEffect(() => {
    localStorage.setItem(setupSeenKey(username), "1");
    void (async () => {
      const id = await ensureDeviceId();
      // a phone that already has notifications on: make sure the server knows it belongs to this person
      await resyncPush(id).catch(() => undefined);
      setDevice({
        ios: /iphone|ipad|ipod/i.test(navigator.userAgent),
        standalone:
          window.matchMedia("(display-mode: standalone)").matches ||
          (navigator as { standalone?: boolean }).standalone === true,
      });
      await refresh();
    })();
    const again = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [refresh, username]);

  if (!state) return <Skeleton className="h-96 w-full rounded-card" />;

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    await work();
    await refresh();
    setBusy(null);
  };
  const turnOn = async () => {
    const r = await enablePush(await ensureDeviceId());
    if (!r.ok) setError(tn(`failed.${r.reason}`));
    return r.ok;
  };
  const test = () =>
    run("test", async () => {
      const sent = await sendTestPush();
      setTestFailed(!sent);
      if (sent) toast.success(t("testSent"));
    });
  const resubscribe = () =>
    run("again", async () => {
      await disablePush();
      if (await turnOn()) setTestFailed(false);
    });

  const pushProblem = state.needsHomeScreen
    ? null
    : state.push === "denied"
      ? t("denied")
      : state.push === "unsupported"
        ? t("pushUnsupported")
        : null;

  return (
    <Card>
      <ol className="space-y-3">
        <Step
          doneLabel={t("done")}
          icon={MapPin}
          title={t("location")}
          body={t("locationBody")}
          done={state.geo === "granted"}
          problem={state.geo === "denied" ? t("denied") : null}
          action={t("allow")}
          loading={busy === "geo"}
          onClick={() => run("geo", askLocation)}
        />
        <Step
          doneLabel={t("done")}
          icon={Camera}
          title={t("camera")}
          body={t("cameraBody")}
          done={state.cam === "granted"}
          problem={state.cam === "denied" ? t("denied") : null}
          action={t("allow")}
          loading={busy === "cam"}
          onClick={() => run("cam", askCamera)}
        />
        <Step
          doneLabel={t("done")}
          icon={Smartphone}
          title={t("install")}
          body={device.ios ? t("installIos") : t("installAndroid")}
          done={device.standalone ? true : state.needsHomeScreen ? false : null}
        />
        <Step
          doneLabel={t("done")}
          icon={Bell}
          title={t("notifications")}
          body={state.needsHomeScreen ? t("notificationsIos") : t("notificationsBody")}
          done={state.push === "on"}
          problem={pushProblem}
          action={state.needsHomeScreen || state.push === "unsupported" ? undefined : t("allow")}
          loading={busy === "push"}
          onClick={() => run("push", turnOn)}
        />
      </ol>
      <InlineError error={error} />
      <InlineError error={testFailed ? t("testFailed") : null} />
      {testFailed && state.push === "on" ? (
        <Button variant="tonal" size="lg" className="mt-2 h-12 w-full" loading={busy === "again"} onClick={resubscribe}>
          {t("resubscribe")}
        </Button>
      ) : null}
      <Button
        variant="secondary"
        size="lg"
        className="mt-4 h-12 w-full"
        disabled={state.push !== "on"}
        loading={busy === "test"}
        onClick={test}
      >
        {t("test")}
      </Button>
    </Card>
  );
}
