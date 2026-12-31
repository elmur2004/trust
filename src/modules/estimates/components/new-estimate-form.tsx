"use client";
/**
 * Starting an estimate: whose it is, where it starts from (blank, an earlier estimate or a template) and, when the
 * office measured the apartment already, its take-off file: the new estimate then opens on its take-off, filled.
 */
import { CircleCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { FileInput } from "@/components/ui/file-input";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { createEstimateAction, estimateOptionsAction } from "../actions";
import type { CopyOption } from "../repo";
import { ClientPicker } from "./client-picker";
import { handOver, useFound, useWorkbook, type HandedOver, type ReadFile } from "./takeoff/import";

export interface NewEstimateStart {
  templateId?: string;
  client?: ComboOption;
  copy?: CopyOption;
}

export function NewEstimateForm({
  regions,
  templates,
  canCreateClient,
  start,
  takeoff,
}: {
  regions: { id: string; nameAr: string }[];
  templates: { id: string; title: string }[];
  canCreateClient: boolean;
  start?: NewEstimateStart;
  /** Read already (the import page): the form doesn't ask for it. */
  takeoff?: HandedOver;
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const send = useWorkbook();
  const found = useFound();
  const [client, setClient] = useState<ComboOption | null>(start?.client ?? null);
  const [blocked, setBlocked] = useState(false);
  const [typedFrom, setFrom] = useState<string | null>(start?.copy ? "copy" : (start?.templateId ?? null));
  const [source, setSource] = useState<CopyOption | null>(start?.copy ?? null);
  const [typedTitle, setTitle] = useState<string | null>(null);
  const [typedArea, setArea] = useState<string | null>(null);
  const [regionId, setRegionId] = useState(
    // the copied estimate's region may have been archived since: the list has only active ones
    (regions.find((r) => r.id === start?.copy?.regionId) ?? regions[0])?.id ?? "",
  );
  const [picked, setPicked] = useState<{ file?: File; reading?: boolean; read?: HandedOver; error?: string }>({});
  const file = takeoff ?? picked.read;
  // "blank", "copy" or a template's id. Until somebody picks, a take-off starts from a template: alone it has no lines
  const from = typedFrom ?? (file ? (templates[0]?.id ?? (takeoff ? "copy" : "blank")) : "blank");
  // the title and the area of the copied estimate are of its client's apartment: not offered for another's, nor
  // beside a take-off, which measures its own
  const theirs = from === "copy" && !file && (!client || client.id === source?.clientId) ? source : null;
  const title = typedTitle ?? (theirs ? t("new.copyTitle", { title: theirs.title }).slice(0, 200) : "");
  const area = typedArea ?? theirs?.areaM2 ?? "";

  const searchEstimates = useCallback(async (q: string) => {
    const r = await estimateOptionsAction({ q });
    return r.ok ? r.data : [];
  }, []);
  // picking the estimate to copy brings its region along (still editable)
  const pickSource = (e: CopyOption | null) => {
    setSource(e);
    if (e && regions.some((r) => r.id === e.regionId)) setRegionId(e.regionId);
  };
  const pickFile = async (f: File | null) => {
    setPicked(f ? { file: f, reading: true } : {});
    if (!f) return;
    const r = await send<ReadFile>(f);
    const read = "error" in r ? null : r.data.takeoff;
    const said = read
      ? { read: { name: f.name, file: read } }
      : { error: "error" in r ? r.error : t("takeoff.file.none") };
    // another was picked while this one was read, or it was taken away
    setPicked((now) => (now.file === f ? { file: f, ...said } : now));
  };
  const create = () =>
    run(
      () =>
        createEstimateAction({
          from:
            from === "copy"
              ? { kind: "copy", versionId: source!.id }
              : from === "blank"
                ? { kind: "blank" }
                : { kind: "template", templateId: from },
          title,
          clientId: client?.id ?? null,
          regionId,
          areaM2: area,
          unmeasured: !!file,
        }),
      (r) => {
        // said after the copy, and left long enough to read on the new estimate
        const notes = [
          r.keptOldPrices ? t("new.keptOldPrices", { n: r.keptOldPrices }) : null,
          r.newPrices ? t("new.newPrices", { n: r.newPrices }) : null,
          r.lostContractor ? t("new.lostContractor", { n: r.lostContractor }) : null,
          file && !handOver(r.versionId, file) ? t("new.fileNotKept") : null,
        ].filter((x) => x !== null);
        if (notes.length) toast.warning(notes.join(" "), { duration: 30_000, closeButton: true });
        // lines measured from rooms: their sizes are the only thing left to type
        if (r.linked && !file) toast(t("new.takeoffNext"));
        router.push(`/estimates/${r.estimateId}/v/${r.versionNo}${r.linked || file ? "/takeoff" : ""}`);
      },
      { inline: true },
    );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (from === "copy" && !source) return;
        create();
      }}
    >
      <Field id="n-title" label={t("new.titleField")}>
        <Input
          id="n-title"
          name="title"
          required
          minLength={2}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("new.titlePlaceholder")}
        />
      </Field>
      <ClientPicker
        id="n-client"
        value={client}
        onChange={setClient}
        onBlocked={setBlocked}
        canCreate={canCreateClient}
        hint={t("new.clientHint")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="n-region" label={t("list.region")}>
          <NativeSelect
            id="n-region"
            name="regionId"
            required
            value={regionId}
            onChange={(e) => setRegionId(e.target.value)}
          >
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nameAr}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="n-area" label={t("new.area")}>
          <Input
            id="n-area"
            name="areaM2"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            inputMode="decimal"
            dir="ltr"
            className="text-start tabular"
          />
        </Field>
      </div>
      <Field
        id="n-from"
        label={t("new.from")}
        hint={file ? t(from === "blank" ? "new.blankWithFile" : "new.fromWithFile") : undefined}
      >
        <NativeSelect id="n-from" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="blank">{t("new.blank")}</option>
          <option value="copy">{t("new.copy")}</option>
          {templates.map((tp) => (
            <option key={tp.id} value={tp.id}>
              {t("new.fromTemplate", { title: tp.title })}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {from === "copy" ? (
        <Field id="n-source" label={t("new.source")} hint={t("new.copyHint")}>
          <Combobox<CopyOption>
            id="n-source"
            value={source}
            onChange={pickSource}
            search={searchEstimates}
            placeholder={t("list.search")}
            emptyText={tc("noResults")}
            loadingText={tc("searching")}
            clearLabel={tc("clear")}
          />
        </Field>
      ) : null}
      {takeoff ? null : (
        <div aria-busy={picked.reading || undefined}>
          <Field
            id="n-takeoff"
            label={t("new.takeoffFile")}
            hint={picked.reading || picked.read ? undefined : t("new.takeoffFileHint")}
          >
            <FileInput id="n-takeoff" accept=".xlsx" file={picked.file ?? null} onFile={(f) => void pickFile(f)} />
          </Field>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-success-600 empty:hidden" role="status">
            {picked.reading ? <span className="text-ink-500">{t("new.readingFile")}</span> : null}
            {picked.read ? (
              <>
                <CircleCheck aria-hidden className="size-4 shrink-0" />
                {t("takeoff.file.found", { what: found(picked.read.file) })}
              </>
            ) : null}
          </p>
          <InlineError error={picked.error ?? null} />
        </div>
      )}
      <InlineError error={error} />
      <div className="flex justify-end">
        <Button type="submit" loading={pending} disabled={blocked || picked.reading || (from === "copy" && !source)}>
          {t("new.create")}
        </Button>
      </div>
    </form>
  );
}
