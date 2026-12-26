"use client";
/**
 * "معايناتي" on the phone (engineer, designer): today, coming, not closed yet, recent. Read from the phone when there
 * is no signal; "تمت" with its photos goes through the outbox (each step idempotent by clientMutationId).
 */
import { Camera, CheckCircle2, ImagePlus, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { useCachedRead } from "@/field/cache";
import { KeptNotice } from "@/field/kept-notice";
import { watchOutbox } from "@/field/outbox/outbox";
import { sendOrQueue, type Step } from "@/field/send";
import { useErrorText } from "@/lib/actions/use-action";
import { mapsUrl } from "@/lib/map-link";
import { todayCairo, workDateOf } from "@/lib/time";
import { shrinkImage } from "@/lib/upload";
import type { MyVisit } from "../repo";

const UPLOAD_URL = "/api/media/upload";
const visitUrl = (id: string) => `/api/v1/field/visits/${id}`;

interface Shot {
  blob: Blob;
  fromLibrary: boolean;
}

export function FieldVisits({ userId, focusId }: { userId: string; focusId?: string }) {
  const t = useTranslations("crm.field");
  const [version, setVersion] = useState(0);
  const [queued, setQueued] = useState<string[]>([]);
  const waiting = useRef(0);
  const read = useCachedRead<MyVisit[]>(`visits:${userId}`, "/api/v1/field/visits", version);
  const { data, error } = read;

  // what waits in the outbox for a visit or its photos; when one of them leaves, ask the server again
  useEffect(
    () =>
      watchOutbox((items) => {
        const mine = items.filter(
          (i) => i.status === "pending" && (i.url.startsWith("/api/v1/field/visits/") || i.body.siteVisitId),
        );
        if (mine.length < waiting.current) setVersion((v) => v + 1);
        waiting.current = mine.length;
        setQueued(mine.filter((i) => !i.body.siteVisitId).map((i) => i.url));
      }),
    [],
  );

  if (!data) return error ? <KeptNotice read={read} /> : <Skeleton className="h-40" />;

  const today = todayCairo();
  const day = (v: MyVisit) => workDateOf(new Date(v.scheduledAt));
  const open = data.filter((v) => v.status === "SCHEDULED");
  const groups: [string, MyVisit[]][] = focusId
    ? [["focus", data.filter((v) => v.id === focusId)]]
    : [
        ["today", data.filter((v) => day(v) === today && v.status !== "CANCELLED")],
        ["overdue", open.filter((v) => day(v) < today)],
        ["coming", open.filter((v) => day(v) > today)],
        ["recent", data.filter((v) => v.status !== "SCHEDULED" && day(v) !== today).reverse()],
      ];
  const shown = groups.filter(([, vs]) => vs.length);

  return (
    <div className="space-y-4">
      <KeptNotice read={read} />
      {shown.length === 0 ? (
        <Card>
          <EmptyState title={focusId ? t("gone") : t("none")} />
        </Card>
      ) : (
        shown.map(([k, vs]) => (
          <section key={k} aria-label={k === "focus" ? undefined : t(k)} className="space-y-2">
            {k === "focus" ? null : <h2 className="text-sm font-medium text-ink-500">{t(k)}</h2>}
            <ul className="space-y-2">
              {vs.map((v) => (
                <li key={v.id}>
                  <VisitCard v={v} queued={queued.includes(visitUrl(v.id))} onSent={() => setVersion((x) => x + 1)} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {focusId ? (
        <Button asChild variant="secondary" className="min-h-12 w-full">
          <Link href="/field/visits">{t("all")}</Link>
        </Button>
      ) : null}
    </div>
  );
}

function VisitCard({ v, queued, onSent }: { v: MyVisit; queued: boolean; onSent: () => void }) {
  const t = useTranslations("crm.field");
  const tc = useTranslations("common");
  const tv = useTranslations("crm.visit");
  const errorText = useErrorText();
  const [form, setForm] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openVisit = v.status === "SCHEDULED" && !queued;

  const photoSteps = async (list: Shot[]): Promise<Step[]> =>
    Promise.all(
      list.map(async (s) => ({
        url: UPLOAD_URL,
        body: { kind: "PHOTO", siteVisitId: v.id, fromLibrary: s.fromLibrary },
        file: { blob: s.blob, name: "visit.jpg" },
        label: t("photoLabel", { client: v.clientName }),
      })),
    );

  const submit = async (steps: Step[]) => {
    setBusy(true);
    setError(null);
    try {
      const r = await sendOrQueue(steps);
      if (!r.queued && !r.result.ok) return setError(errorText(r.result));
      toast.success(r.queued ? t("queued") : tc("saved"));
      setForm(false);
      setShots([]);
      onSent();
    } finally {
      setBusy(false);
    }
  };

  const pick = async (files: FileList | null, fromLibrary: boolean) => {
    const added = await Promise.all([...(files ?? [])].map(async (f) => ({ blob: await shrinkImage(f), fromLibrary })));
    if (!added.length) return;
    // on a visit already closed a photo is saved at once
    if (!openVisit) return submit(await photoSteps(added));
    setShots((s) => [...s, ...added].slice(0, 10));
  };

  const pickers = (
    <div className="flex flex-wrap gap-2">
      {(
        [
          [false, <Camera key="c" aria-hidden />, t("takePhoto")],
          [true, <ImagePlus key="l" aria-hidden />, t("pickPhoto")],
        ] as const
      ).map(([fromLibrary, icon, label]) => (
        <Button key={label} asChild variant="secondary" className="min-h-12 flex-1">
          <label>
            {icon}
            {label}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label={label}
              {...(fromLibrary ? { multiple: true } : { capture: "environment" as const })}
              disabled={busy}
              onChange={(e) => {
                void pick(e.target.files, fromLibrary);
                e.target.value = "";
              }}
            />
          </label>
        </Button>
      ))}
    </div>
  );

  return (
    <Card className="space-y-3 p-4" data-testid={`visit-${v.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-medium text-ink-900">{v.clientName}</p>
          <p className="text-sm text-ink-500 tabular">
            <DateText value={v.scheduledAt} time />
          </p>
        </div>
        {queued ? (
          <StatusChip tone="warning">{t("waiting")}</StatusChip>
        ) : (
          <StatusChip tone={v.status === "DONE" ? "success" : v.status === "CANCELLED" ? "neutral" : "info"}>
            {tv(`statuses.${v.status}`)}
          </StatusChip>
        )}
      </div>
      {v.address ? <p className="text-ink-700">{v.address}</p> : null}
      {v.notes ? <p className="whitespace-pre-line text-ink-700">{v.notes}</p> : null}
      {(v.outcome ?? v.cancelReason) ? (
        <p className="whitespace-pre-line text-ink-700">{v.outcome ?? v.cancelReason}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary" className="min-h-12 flex-1">
          <a href={`tel:${v.phone}`}>
            <Phone aria-hidden />
            {t("call")}
          </a>
        </Button>
        {v.lat && v.lng ? (
          <Button asChild variant="secondary" className="min-h-12 flex-1">
            <a href={mapsUrl(v.lat, v.lng)} target="_blank" rel="noreferrer">
              <MapPin aria-hidden />
              {tv("openMap")}
            </a>
          </Button>
        ) : null}
      </div>
      {v.photos.length ? (
        <ul className="flex flex-wrap gap-2">
          {v.photos.map((id, i) => (
            <li key={id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
              <img
                src={`/api/media/${id}?thumb=1`}
                alt={tv("photoAlt", { n: i + 1 })}
                loading="lazy"
                className="size-20 rounded-xl bg-ink-100 object-cover"
              />
            </li>
          ))}
        </ul>
      ) : null}
      {openVisit && !form ? (
        <Button className="min-h-12 w-full" onClick={() => setForm(true)}>
          <CheckCircle2 aria-hidden />
          {tv("complete")}
        </Button>
      ) : null}
      {openVisit && form ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void photoSteps(shots).then((steps) =>
              submit([
                ...steps,
                {
                  url: visitUrl(v.id),
                  body: { outcome: outcome.trim() },
                  label: t("doneLabel", { client: v.clientName }),
                },
              ]),
            );
          }}
        >
          <Field id={`out-${v.id}`} label={tv("outcome")}>
            <Textarea
              id={`out-${v.id}`}
              required
              minLength={2}
              maxLength={2000}
              autoFocus
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </Field>
          {pickers}
          {shots.length ? <p role="status">{t("photosReady", { n: shots.length })}</p> : null}
          <InlineError error={error} />
          <Button type="submit" className="min-h-12 w-full" loading={busy}>
            {t("save")}
          </Button>
        </form>
      ) : null}
      {!openVisit && v.status !== "CANCELLED" ? pickers : null}
      {openVisit && form ? null : <InlineError error={error} />}
    </Card>
  );
}
