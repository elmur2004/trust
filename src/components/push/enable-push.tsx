"use client";
/** "Notifications on this device": the current state, one button to turn them on or off, and a real test push. */
import { BellOff, BellRing } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { disablePush, enablePush, needsHomeScreen, pushState, sendTestPush, type PushState } from "@/lib/push/client";

export function EnablePush({ deviceId }: { deviceId?: () => Promise<string | null> }) {
  const t = useTranslations("notifications.device");
  const [state, setState] = useState<PushState | null>(null);
  const [homeScreen, setHomeScreen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => {
    let live = true;
    void pushState().then((s) => {
      if (!live) return;
      setState(s);
      setHomeScreen(needsHomeScreen());
    });
    return () => {
      live = false;
    };
  }, []);

  const on = () =>
    start(async () => {
      setError(null);
      const r = await enablePush((await deviceId?.()) ?? null);
      setState(await pushState());
      if (r.ok) toast.success(t("turnedOn"));
      else setError(t(`failed.${r.reason}`));
    });
  const off = () =>
    start(async () => {
      setError(null);
      await disablePush();
      setState(await pushState());
      toast.success(t("turnedOff"));
    });
  const test = () =>
    start(async () => {
      setError(null);
      if (await sendTestPush()) toast.success(t("testSent"));
      else setError(t("testFailed"));
    });

  if (!state) return <div className="h-16" aria-hidden />;
  const isOn = state === "on";
  const Icon = isOn ? BellRing : BellOff;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${isOn ? "text-success-600" : "text-ink-400"}`} />
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-medium text-ink-900">{t("title")}</p>
          <p className="text-sm text-ink-500">
            {homeScreen ? t("homeScreen") : state === "unsupported" ? t("failed.unsupported") : t(`state.${state}`)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isOn ? (
            <>
              <Button size="sm" variant="secondary" className="min-h-11" loading={busy} onClick={test}>
                {t("test")}
              </Button>
              <Button size="sm" variant="ghost" className="min-h-11" disabled={busy} onClick={off}>
                {t("turnOff")}
              </Button>
            </>
          ) : state === "unsupported" || homeScreen ? null : (
            <Button size="sm" variant="tonal" className="min-h-11" loading={busy} onClick={on}>
              {t("turnOn")}
            </Button>
          )}
        </div>
      </div>
      <InlineError error={error} />
    </div>
  );
}
