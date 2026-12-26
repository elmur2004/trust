"use client";
/**
 * The estimate's client field: search, or add a new client (name + mobile) without leaving the form, with the
 * unpaid estimate-preparation warning for whoever is picked.
 */
import { UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Field, Input } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { createClientAction } from "@/modules/crm/actions";
import { clientOptionsAction, prepStatusAction } from "../actions";
import type { PrepStatus } from "../prep";

export function ClientPicker({
  id,
  value,
  onChange,
  onBlocked,
  canCreate,
  hint,
}: {
  id: string;
  value: ComboOption | null;
  onChange: (v: ComboOption | null) => void;
  /** True while this client may not start an estimate (the form holds its save button). */
  onBlocked?: (blocked: boolean) => void;
  canCreate: boolean;
  hint?: string;
}) {
  const t = useTranslations("estimates.client");
  const tl = useTranslations("estimates");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [missing, setMissing] = useState<"name" | "phone" | null>(null);
  const search = useCallback(async (q: string) => {
    const r = await clientOptionsAction({ q });
    return r.ok ? r.data : [];
  }, []);

  const add = () => {
    const need = name.trim().length < 2 ? "name" : !phone.trim() ? "phone" : null;
    setMissing(need);
    if (need) return document.getElementById(`${id}-${need}`)?.focus();
    run(
      () => createClientAction({ name, phone }),
      (r) => {
        onChange({ id: r.clientId, label: name.trim(), hint: r.code });
        if (r.duplicatePhoneOf) toast.warning(t("duplicatePhone", { name: r.duplicatePhoneOf.name }));
        else toast.success(t("added"));
        setAdding(false);
        setName("");
        setPhone("");
      },
      { inline: true },
    );
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    add();
  };

  return (
    <div className="space-y-2">
      <Field id={id} label={tl("list.client")} hint={hint}>
        <Combobox
          id={id}
          value={value}
          onChange={onChange}
          search={search}
          placeholder={tl("new.clientPlaceholder")}
          emptyText={tc("noResults")}
          loadingText={tc("searching")}
          clearLabel={tc("clear")}
        />
      </Field>
      {canCreate && !adding ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(true)}>
          <UserPlus aria-hidden />
          {t("new")}
        </Button>
      ) : null}
      {adding ? (
        <fieldset className="space-y-3 rounded-panel bg-surface-2 p-3 ring-1 ring-ink-200">
          <legend className="sr-only">{t("new")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id={`${id}-name`} label={t("name")} error={missing === "name" ? t("nameRequired") : undefined}>
              <Input
                id={`${id}-name`}
                value={name}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={onEnter}
              />
            </Field>
            <Field id={`${id}-phone`} label={t("phone")} error={missing === "phone" ? t("phoneRequired") : undefined}>
              <Input
                id={`${id}-phone`}
                value={phone}
                inputMode="tel"
                dir="ltr"
                className="text-start tabular"
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={onEnter}
              />
            </Field>
          </div>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
              {tc("close")}
            </Button>
            <Button type="button" variant="secondary" size="sm" loading={pending} onClick={add}>
              {t("add")}
            </Button>
          </div>
        </fieldset>
      ) : null}
      <PrepNotice key={value?.id ?? "none"} clientId={value?.id ?? null} onBlocked={onBlocked} />
    </div>
  );
}

function PrepNotice({ clientId, onBlocked }: { clientId: string | null; onBlocked?: (blocked: boolean) => void }) {
  const t = useTranslations("estimates.prep");
  const [status, setStatus] = useState<PrepStatus | null>(null);
  useEffect(() => {
    let live = true;
    onBlocked?.(false);
    if (clientId)
      void prepStatusAction({ clientId }).then((r) => {
        if (!live || !r.ok) return;
        setStatus(r.data);
        onBlocked?.(r.data.blocked);
      });
    return () => {
      live = false;
    };
  }, [clientId, onBlocked]);
  if (!status?.warn) return null;
  return (
    <p role="alert" className="rounded-panel bg-warning-50 px-3 py-2 text-sm text-warning-700">
      {status.state === "UNPAID" ? t("unpaid") : t("none")} {status.blocked ? t("blocked") : null}
    </p>
  );
}
