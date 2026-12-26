"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/trust/password-input";
import { Field, Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";
import { syncLocaleAction } from "@/modules/users/actions";

/** Signs in over HTTP (/api/auth/sign-in/username) so Better Auth's rate limit applies. Phone works too. */
export function LoginForm({ next }: { next: string | null }) {
  const t = useTranslations("auth");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError(null);
    setPending(true);
    const { error: err } = await authClient.signIn.username({
      username: String(form.get("identifier") ?? "").trim(),
      password: String(form.get("password") ?? ""),
    });
    if (err) {
      setPending(false);
      if (err.status === 429) setError(t("errors.tooMany"));
      else if (err.code === "BANNED_USER" || err.message === "BANNED_USER") setError(t("errors.banned"));
      else if (err.status === 401 || err.status === 422 || err.status === 400) setError(t("errors.invalidCredentials"));
      else setError(t("errors.generic"));
      return;
    }
    await syncLocaleAction().catch(() => undefined); // the language follows the account to a new device
    router.replace(next ?? "/");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      <Field id="identifier" label={t("identifier")} hint={t("identifierHint")}>
        <Input
          id="identifier"
          name="identifier"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          dir="ltr"
          className="text-start"
          aria-describedby="identifier-hint"
        />
      </Field>
      <Field id="password" label={t("password")}>
        <PasswordInput id="password" name="password" autoComplete="current-password" required />
      </Field>
      {error ? (
        <p role="alert" className="rounded-control bg-danger-50 px-4 py-3 text-sm text-danger-600">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
