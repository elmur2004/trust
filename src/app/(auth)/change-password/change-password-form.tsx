"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { PASSWORD_MIN } from "@/lib/auth/constants";
import { changePasswordAction } from "@/modules/users/actions";

export function ChangePasswordForm({ home }: { home: string }) {
  const t = useTranslations("auth.changePassword");
  const tErr = useTranslations("errors");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const currentPassword = String(f.get("current") ?? "");
    const newPassword = String(f.get("new") ?? "");
    if (newPassword.length < PASSWORD_MIN) return setError(t("tooShort", { min: PASSWORD_MIN }));
    if (newPassword !== String(f.get("confirm") ?? "")) return setError(t("mismatch"));
    if (newPassword === currentPassword) return setError(t("sameAsOld"));
    setError(null);
    start(async () => {
      const r = await changePasswordAction({ currentPassword, newPassword });
      if (!r.ok) {
        setError(r.code === "WRONG_PASSWORD" ? t("wrongCurrent") : tErr.has(r.code) ? tErr(r.code) : tErr("INTERNAL"));
        return;
      }
      toast.success(t("done"));
      router.replace(home);
      router.refresh();
    });
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      <Field id="current" label={t("current")}>
        <Input
          id="current"
          name="current"
          type="password"
          autoComplete="current-password"
          required
          dir="ltr"
          className="text-start"
        />
      </Field>
      <Field id="new" label={t("new")} hint={t("hint", { min: PASSWORD_MIN })}>
        <Input
          id="new"
          name="new"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          required
          dir="ltr"
          className="text-start"
        />
      </Field>
      <Field id="confirm" label={t("confirm")}>
        <Input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          dir="ltr"
          className="text-start"
        />
      </Field>
      {error ? (
        <p role="alert" className="rounded-control bg-danger-50 px-4 py-3 text-sm text-danger-600">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        {t("submit")}
      </Button>
    </form>
  );
}
