"use client";
/** A visit on an office screen: its place, photos, the actions on it and their dialogs (profile and /visits). */
import { CheckCircle2, ImagePlus, MapPin, Pencil, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { FileUpload } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput, TimeInput } from "@/components/ui/date-input";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { mapsUrl } from "@/lib/map-link";
import { cairoHm, cairoLocalToIso, workDateOf } from "@/lib/time";
import { cancelVisitAction, completeVisitAction, scheduleVisitAction } from "../actions";
import { keepCurrent } from "./keep-current";

export interface VisitView {
  id: string;
  scheduledAt: string;
  status: string;
  isPaid: boolean;
  address: string | null;
  lat: string | null;
  lng: string | null;
  notes: string | null;
  engineerId: string | null;
  engineerName?: string | null;
  photos: string[];
}

export type VisitDlg =
  | { kind: "new"; clientId: string }
  | { kind: "edit" | "complete" | "cancel" | "photos"; clientId: string; visit: VisitView };

export function MapButton({ lat, lng }: { lat: string | null; lng: string | null }) {
  const t = useTranslations("crm.visit");
  if (!lat || !lng) return null;
  return (
    <a
      href={mapsUrl(lat, lng)}
      target="_blank"
      rel="noreferrer"
      className="tap-area inline-flex items-center gap-1 text-sm text-ink-900 underline decoration-ink-300 underline-offset-4"
    >
      <MapPin aria-hidden className="size-4" />
      {t("openMap")}
    </a>
  );
}

export function VisitPhotos({ ids }: { ids: string[] }) {
  const t = useTranslations("crm.visit");
  if (ids.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id, i) => (
        <li key={id}>
          <a href={`/api/media/${id}`} target="_blank" rel="noreferrer" className="block rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
            <img
              src={`/api/media/${id}?thumb=1`}
              alt={t("photoAlt", { n: i + 1 })}
              loading="lazy"
              className="size-16 rounded-xl bg-ink-100 object-cover"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function VisitActions({
  visit,
  clientId,
  onOpen,
}: {
  visit: VisitView;
  clientId: string;
  onOpen: (d: VisitDlg) => void;
}) {
  const t = useTranslations("crm.visit");
  const open = (kind: "edit" | "complete" | "cancel" | "photos") => onOpen({ kind, clientId, visit });
  return (
    <>
      {visit.status === "SCHEDULED" ? (
        <>
          <Button size="sm" variant="tonal" onClick={() => open("complete")}>
            <CheckCircle2 aria-hidden />
            {t("complete")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => open("edit")}>
            <Pencil aria-hidden />
            {t("edit")}
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={t("cancel")} onClick={() => open("cancel")}>
            <XCircle aria-hidden />
          </Button>
        </>
      ) : null}
      {visit.status === "CANCELLED" ? null : (
        <Button size="sm" variant="ghost" onClick={() => open("photos")}>
          <ImagePlus aria-hidden />
          {t("addPhotos")}
        </Button>
      )}
    </>
  );
}

export function VisitDialog({
  dlg,
  staff,
  onDone,
}: {
  dlg: VisitDlg;
  staff: { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const title = {
    new: t("scheduleVisit"),
    edit: t("visit.editTitle"),
    complete: t("visit.complete"),
    cancel: t("visit.cancel"),
    photos: t("visit.photos"),
  }[dlg.kind];
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription className="sr-only">{title}</DialogDescription>
      {dlg.kind === "new" || dlg.kind === "edit" ? (
        <ScheduleForm
          clientId={dlg.clientId}
          visit={dlg.kind === "edit" ? dlg.visit : null}
          staff={staff}
          onDone={onDone}
        />
      ) : null}
      {dlg.kind === "complete" || dlg.kind === "cancel" ? (
        <CloseForm kind={dlg.kind} clientId={dlg.clientId} visitId={dlg.visit.id} onDone={onDone} />
      ) : null}
      {dlg.kind === "photos" ? <PhotosForm visit={dlg.visit} /> : null}
    </DialogContent>
  );
}

/** Exported for its tests. */
export function ScheduleForm({
  clientId,
  visit,
  staff,
  onDone,
}: {
  clientId: string;
  visit: VisitView | null;
  staff: { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [date, setDate] = useState(visit ? workDateOf(new Date(visit.scheduledAt)) : "");
  const [time, setTime] = useState(visit ? cairoHm(visit.scheduledAt) : "");
  const [paid, setPaid] = useState(visit?.isPaid ?? false);
  const pin = visit?.lat && visit.lng ? `${visit.lat}, ${visit.lng}` : "";
  const people = keepCurrent<{ id: string; name: string; gone?: boolean }>(
    staff,
    visit?.engineerId ? { id: visit.engineerId, name: visit.engineerName ?? "—" } : null,
  );
  return (
    <form
      className="mt-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const s = (k: string) => String(f.get(k) ?? "");
        run(
          () =>
            scheduleVisitAction({
              id: visit?.id,
              clientId,
              scheduledAt: date && time ? cairoLocalToIso(`${date}T${time}`) : "",
              engineerId: s("engineerId"),
              address: s("address"),
              isPaid: paid,
              // an untouched pin is not sent: it stays exactly as saved
              place: s("place") === pin ? undefined : s("place"),
              notes: s("notes"),
            }),
          () => {
            toast.success(tc("saved"));
            onDone();
          },
          { inline: true },
        );
      }}
    >
      <Field id="v-at" label={tc("dateTime")}>
        <div className="grid gap-2 sm:grid-cols-2">
          <DateInput id="v-at" required autoFocus value={date} onValueChange={setDate} />
          <TimeInput label={tc("dateTime")} required value={time} onValueChange={setTime} />
        </div>
      </Field>
      <Field id="v-eng" label={t("visit.engineer")}>
        <NativeSelect id="v-eng" name="engineerId" defaultValue={visit?.engineerId ?? ""}>
          <option value="">{tc("none")}</option>
          {people.map((u) => (
            <option key={u.id} value={u.id}>
              {u.gone ? `${u.name} (${t("notListed")})` : u.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="v-addr" label={t("fields.address")} hint={visit ? undefined : t("visit.addressHint")}>
        <Input id="v-addr" name="address" defaultValue={visit?.address ?? ""} />
      </Field>
      <Field id="v-place" label={t("visit.place")} hint={t("visit.placeHint")}>
        <Input id="v-place" name="place" defaultValue={pin} dir="ltr" className="text-start" />
      </Field>
      <Field id="v-notes" label={t("visit.notes")}>
        <Textarea id="v-notes" name="notes" defaultValue={visit?.notes ?? ""} />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm text-ink-700">
        <Checkbox checked={paid} onChange={(e) => setPaid(e.target.checked)} />
        {t("visit.paidYes")}
      </label>
      <InlineError error={error} />
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}

function CloseForm({
  kind,
  clientId,
  visitId,
  onDone,
}: {
  kind: "complete" | "cancel";
  clientId: string;
  visitId: string;
  onDone: () => void;
}) {
  const t = useTranslations("crm.visit");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  return (
    <form
      className="mt-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const text = String(new FormData(e.currentTarget).get("text") ?? "");
        run(
          () =>
            kind === "complete"
              ? completeVisitAction({ visitId, clientId, outcome: text })
              : cancelVisitAction({ visitId, clientId, reason: text }),
          () => {
            toast.success(tc("saved"));
            onDone();
          },
          { inline: true },
        );
      }}
    >
      <Field id="v-text" label={kind === "complete" ? t("outcome") : tc("reason")}>
        <Textarea id="v-text" name="text" required minLength={kind === "complete" ? 2 : 3} autoFocus />
      </Field>
      <InlineError error={error} />
      <div className="flex justify-end">
        <Button type="submit" variant={kind === "cancel" ? "danger" : "primary"} loading={pending}>
          {kind === "cancel" ? t("cancel") : tc("save")}
        </Button>
      </div>
    </form>
  );
}

function PhotosForm({ visit }: { visit: VisitView }) {
  const t = useTranslations("crm.visit");
  const router = useRouter();
  return (
    <div className="mt-6 space-y-4">
      <VisitPhotos ids={visit.photos} />
      {/* each photo is saved on the visit as soon as it is uploaded */}
      <FileUpload
        label={t("addPhotos")}
        kind="PHOTO"
        target={{ siteVisitId: visit.id }}
        value={[]}
        onChange={() => router.refresh()}
        max={10}
      />
    </div>
  );
}
