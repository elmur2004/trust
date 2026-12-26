"use client";
/**
 * Today's "this phone is not ready" card: one line and one action for each missing thing. The first time a person opens
 * Today on a phone that is not ready, they are taken to the setup screen instead (once).
 */
import { Bell, Camera, MapPin, Smartphone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { ensureDeviceId } from "@/field/device";
import { enablePush } from "@/lib/push/client";
import { askCamera, askLocation, readSetup, setupIssues, setupSeenKey, type SetupIssue } from "./setup-state";

const ICONS = { location: MapPin, camera: Camera, install: Smartphone, notifications: Bell } as const;
const ACTIONS = { location: "allowLocation", camera: "allowCamera", notifications: "enableNotifications" } as const;

export function SetupCard({ username }: { username: string }) {
  const t = useTranslations("field.setup");
  const tn = useTranslations("notifications.device");
  const router = useRouter();
  const [issues, setIssues] = useState<SetupIssue[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const found = setupIssues(await readSetup());
    setIssues(found);
    return found;
  }, []);

  useEffect(() => {
    void readSetup().then((state) => {
      const found = setupIssues(state);
      setIssues(found);
      const key = setupSeenKey(username);
      if (!found.length || localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
      router.replace("/field/onboarding");
    });
    const again = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [refresh, router, username]);

  if (!issues.length) return null;

  const fix = async (step: "location" | "camera" | "notifications") => {
    setBusy(step);
    setError(null);
    if (step === "location") await askLocation();
    else if (step === "camera") await askCamera();
    else {
      const r = await enablePush(await ensureDeviceId());
      if (!r.ok) setError(tn(`failed.${r.reason}`));
    }
    await refresh();
    setBusy(null);
  };

  return (
    <Card className="space-y-2 bg-warning-50">
      <h2 className="font-medium text-warning-700">{t("title")}</h2>
      <ul className="space-y-2">
        {issues.map(({ step, blocked }) => {
          const Icon = ICONS[step];
          return (
            <li key={step} className="flex flex-wrap items-center gap-3">
              <Icon aria-hidden className="size-5 shrink-0 text-warning-700" />
              <p className="min-w-0 flex-1 basis-32 text-sm text-warning-700">{t(step)}</p>
              {blocked || step === "install" ? (
                <Button asChild variant="secondary" className="min-h-12">
                  <Link href="/field/onboarding">{t("howTo")}</Link>
                </Button>
              ) : (
                <Button variant="secondary" className="min-h-12" loading={busy === step} onClick={() => fix(step)}>
                  {t(ACTIONS[step])}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <InlineError error={error} />
    </Card>
  );
}
