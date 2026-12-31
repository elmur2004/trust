"use client";
/** Edit a draft's header, give an estimate past its draft its client, and show how the client answered. */
import { Paperclip } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import type { ComboOption } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { dmy, workDateOf } from "@/lib/time";
import { setClientAction, updateHeaderAction } from "../../actions";
import { ClientPicker } from "../client-picker";
import { useEditor } from "./context";

const clientOf = (c: { id: string; name: string; code: string } | null): ComboOption | null =>
  c ? { id: c.id, label: c.name, hint: c.code } : null;

export function DetailsDialog({
  regions,
  canCreateClient,
  onDone,
}: {
  regions: { id: string; nameAr: string }[];
  canCreateClient: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const router = useRouter();
  const { dto, mutate, pending, error } = useEditor();
  const [ask, confirmDialog] = useConfirm();
  const v = dto.version;
  const isTemplate = dto.estimate.kind === "TEMPLATE";
  const [client, setClient] = useState<ComboOption | null>(clientOf(dto.estimate.client));
  const [blocked, setBlocked] = useState(false);
  const clientChanged = (client?.id ?? null) !== (dto.estimate.client?.id ?? null);
  // the region in use stays selectable even if it was archived meanwhile
  const options = regions.some((r) => r.id === v.region.id) ? regions : [v.region, ...regions];
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("details.title")}</DialogTitle>
      <DialogDescription>{isTemplate ? t("details.templateHint") : t("details.hint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          const send = (keepWork?: true) =>
            updateHeaderAction({
              versionId: v.id,
              expectedRevision: v.editRevision,
              title: s("title"),
              regionId: s("regionId"),
              keepWork,
              ...(isTemplate
                ? {}
                : {
                    ...(clientChanged ? { clientId: client?.id ?? null } : {}),
                    areaM2: s("areaM2"),
                    validUntil: s("validUntil"),
                    terms: s("terms"),
                    notes: s("notes"),
                  }),
            });
          mutate(
            async () => {
              const r = await send();
              // left without a client, there is nobody to say whose it is
              if (r.ok || r.code !== "CLIENT_WORK_STAYS" || !client) return r;
              const sure = await ask({
                title: t("details.workStays"),
                body: t("details.workStaysBody"),
                action: t("details.keepWork"),
              });
              return sure ? send(true) : r;
            },
            () => {
              toast.success(t("details.saved"));
              onDone();
              // a new region (or client) changes what the page computed: the price-drift banner among it
              router.refresh();
            },
            { inline: true },
          );
        }}
      >
        <Field id="e-title" label={isTemplate ? t("templates.name") : t("new.titleField")}>
          <Input id="e-title" name="title" required minLength={2} defaultValue={dto.estimate.title} />
        </Field>
        {isTemplate ? null : dto.estimate.clientFixed ? (
          <div data-testid="client-fixed">
            <p className="text-sm font-medium text-ink-900">{t("list.client")}</p>
            <p className="mt-1 text-sm text-ink-900">{dto.estimate.client!.name}</p>
            <p className="mt-1 text-xs text-ink-500">{t("details.clientFixed")}</p>
          </div>
        ) : (
          <ClientPicker
            id="e-client"
            value={client}
            onChange={setClient}
            onBlocked={setBlocked}
            canCreate={canCreateClient}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="e-region" label={t("list.region")} hint={t("details.regionHint")}>
            <NativeSelect id="e-region" name="regionId" required defaultValue={v.region.id}>
              {options.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {isTemplate ? null : (
            <>
              <Field id="e-area" label={t("new.area")}>
                <Input
                  id="e-area"
                  name="areaM2"
                  inputMode="decimal"
                  dir="ltr"
                  className="text-start tabular"
                  defaultValue={dto.estimate.areaM2 ?? ""}
                />
              </Field>
              <Field id="e-valid" label={t("details.validUntil")} hint={t("details.validUntilHint")}>
                <DateInput id="e-valid" name="validUntil" defaultValue={v.validUntil ?? ""} />
              </Field>
            </>
          )}
        </div>
        {isTemplate ? null : (
          <>
            <Field id="e-terms" label={t("details.terms")} hint={t("details.termsHint")}>
              <Textarea id="e-terms" name="terms" rows={4} maxLength={8000} defaultValue={v.terms ?? ""} />
            </Field>
            <Field id="e-notes" label={t("details.notes")} hint={t("details.notesHint")}>
              <Textarea id="e-notes" name="notes" rows={2} maxLength={4000} defaultValue={v.notes ?? ""} />
            </Field>
          </>
        )}
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending} disabled={blocked && clientChanged}>
            {tc("save")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </DialogContent>
  );
}

export function ClientDialog({ canCreateClient, onDone }: { canCreateClient: boolean; onDone: () => void }) {
  const t = useTranslations("estimates.client");
  const tc = useTranslations("common");
  const router = useRouter();
  const { dto, mutate, pending, error } = useEditor();
  const [client, setClient] = useState<ComboOption | null>(null);
  const [blocked, setBlocked] = useState(false);
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("setTitle")}</DialogTitle>
      <DialogDescription>{t("setHint")}</DialogDescription>
      <div className="mt-6 space-y-4">
        <ClientPicker
          id="s-client"
          value={client}
          onChange={setClient}
          onBlocked={setBlocked}
          canCreate={canCreateClient}
        />
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button
            type="button"
            loading={pending}
            disabled={!client || blocked}
            onClick={() =>
              mutate(
                () => setClientAction({ estimateId: dto.estimate.id, versionId: dto.version.id, clientId: client!.id }),
                () => {
                  toast.success(t("set"));
                  onDone();
                  router.refresh();
                },
                { inline: true },
              )
            }
          >
            {t("save")}
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}

/** When, by whom and with what paper the client's answer was recorded. */
export function DecisionCard() {
  const t = useTranslations("estimates.decision");
  const { dto } = useEditor();
  const d = dto.decision;
  if (!d) return null;
  return (
    <Card className="mb-4" data-testid="decision">
      <h2 className="text-sm font-medium text-ink-900">
        {t(d.accepted ? "recordedAccepted" : "recordedRejected", { date: dmy(workDateOf(new Date(d.at))) })}
      </h2>
      <p className="mt-1 text-sm text-ink-500">
        {d.by ? t("by", { name: d.by }) : null}
        {d.channel === "PORTAL" ? ` · ${t("portal")}` : null}
      </p>
      {d.note ? <p className="mt-2 text-sm whitespace-pre-line text-ink-900">{d.note}</p> : null}
      {d.evidence ? (
        <a
          href={`/api/media/${d.evidence.id}`}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-control text-sm text-gold-700 underline underline-offset-4"
        >
          <Paperclip aria-hidden className="size-4" />
          <bdi>{d.evidence.name ?? t("evidence")}</bdi>
        </a>
      ) : null}
    </Card>
  );
}
