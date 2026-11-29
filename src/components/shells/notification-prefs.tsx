"use client";
/** Per-group notification preferences (in-app and push); mandatory groups are shown on and locked. */
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";

type Pref = { group: string; mandatory: boolean; inApp: boolean; push: boolean };

export function NotificationPrefs() {
  const t = useTranslations("notifications");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications/preferences").then((x) => x.json());
      if (!r.ok) throw new Error("preferences failed");
      setPrefs(r.data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  const save = async (p: Pref) => {
    setSaving(p.group); // one change at a time: no double toggles while a save is in flight
    const r = await fetch("/api/notifications/preferences", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ group: p.group, inApp: p.inApp, push: p.push }),
    })
      .then((x) => x.json())
      .catch(() => ({ ok: false, code: "OFFLINE" }));
    setSaving(null);
    if (r.ok) {
      setPrefs((xs) => xs?.map((x) => (x.group === p.group ? p : x)) ?? null);
      toast.success(t("saved"));
    } else toast.error(te.has(r.code) ? te(r.code) : te("INTERNAL"));
  };
  if (failed && !prefs)
    return (
      <div className="flex flex-wrap items-center gap-3" role="alert">
        <p className="text-sm text-danger-600">{te("INTERNAL")}</p>
        <Button size="sm" variant="secondary" className="min-h-12" onClick={() => void load()}>
          {tc("retry")}
        </Button>
      </div>
    );
  if (!prefs)
    return (
      <div className="space-y-2" aria-hidden>
        {[0, 1, 2, 3, 4].map((k) => (
          <Skeleton key={k} className="h-12 w-full" />
        ))}
      </div>
    );
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t("prefsTitle")}</caption>
      <thead>
        <tr className="text-ink-500">
          <th className="py-2 text-start font-medium">{t("group")}</th>
          <th className="py-2 text-center font-medium">{t("inApp")}</th>
          <th className="py-2 text-center font-medium">{t("push")}</th>
        </tr>
      </thead>
      <tbody>
        {prefs.map((p) => (
          <tr key={p.group} className="min-h-12 border-t border-ink-100">
            <td className="py-2">
              {t(`groups.${p.group}`)}
              {p.mandatory ? <span className="block text-xs text-ink-500">{t("mandatory")}</span> : null}
            </td>
            {(["inApp", "push"] as const).map((k) => (
              <td key={k} className="py-2 text-center">
                <label className="inline-grid size-12 cursor-pointer place-items-center">
                  <Checkbox
                    aria-label={`${t(`groups.${p.group}`)} — ${t(k)}`}
                    checked={p[k]}
                    disabled={p.mandatory || saving !== null}
                    onChange={(e) => void save({ ...p, [k]: e.target.checked })}
                  />
                </label>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
