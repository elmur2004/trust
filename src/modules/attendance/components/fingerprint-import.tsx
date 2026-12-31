"use client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { FileInput } from "@/components/ui/file-input";
import { Field, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useErrorText } from "@/lib/actions/use-action";
import { dmy } from "@/lib/time";
import type { FingerprintPreview } from "../fingerprint";

const FIELDS = ["ref", "datetime", "date", "clock", "state"] as const;
type Mapping = FingerprintPreview["mapping"];

export function FingerprintImport() {
  const t = useTranslations("attendance.fingerprint");
  const tc = useTranslations("common");
  const tk = useTranslations("attendance.kinds");
  const errorText = useErrorText();
  const router = useRouter();
  const locale = useLocale();
  const time = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<FingerprintPreview | null>(null);
  /** The columns the person chose (null = the file's headers are recognised and left as they are). */
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = async (mode: "preview" | "commit") => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    if (mapping?.ref != null && (mapping.datetime != null || mapping.date != null))
      form.set("mapping", JSON.stringify(mapping));
    const res = await fetch(`/api/attendance/fingerprint?mode=${mode}`, { method: "POST", body: form }).catch(
      () => null,
    );
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (!body?.ok) return setError(body ? errorText(body) : t("failed"));
    if (mode === "preview") {
      const data = body.data as FingerprintPreview;
      setPreview(data);
      setMapping((m) => m ?? (data.needsMapping ? data.mapping : null));
      setStale(false);
    } else {
      const r = body.data as { inserted: number; linked: number };
      toast.success(r.inserted ? t("imported", { n: r.inserted }) : t("linked", { n: r.linked }));
      setPreview(null);
      setFile(null);
      router.push("/attendance/exceptions");
    }
  };
  const chosen = mapping ?? preview?.mapping;
  const complete = chosen?.ref != null && (chosen.datetime != null || chosen.date != null);
  const ready = preview && !preview.needsMapping && !stale && (!preview.alreadyImported || preview.linkable > 0);
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <Field id="fp-file" label={t("file")} hint={t("fileHint")}>
          <FileInput
            id="fp-file"
            accept=".xlsx,.csv"
            file={file}
            onFile={(f) => {
              setFile(f);
              setPreview(null);
              setMapping(null);
              setError(null);
            }}
          />
        </Field>
        {preview && chosen ? (
          <details open={preview.needsMapping || preview.errors.length > 0 || mapping !== null}>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-900">
              {t("columns")}
            </summary>
            {preview.needsMapping ? <p className="mb-2 text-sm text-warning-700">{t("needsMapping")}</p> : null}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {FIELDS.map((k) => (
                <Field key={k} id={`fp-${k}`} label={t(`column.${k}`)}>
                  <NativeSelect
                    id={`fp-${k}`}
                    value={chosen[k] ?? ""}
                    onChange={(e) => {
                      setMapping({ ...chosen, [k]: e.target.value === "" ? null : Number(e.target.value) });
                      setStale(true);
                    }}
                  >
                    <option value="">{t("noColumn")}</option>
                    {preview.columns.map((c) => (
                      <option key={c.index} value={c.index}>
                        {c.header || t("columnNo", { n: c.index + 1 })}
                        {c.sample ? ` (${c.sample})` : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-500">{t("columnsHint")}</p>
          </details>
        ) : null}
        <InlineError error={error} />
        <div className="flex flex-wrap gap-2">
          <Button
            variant={ready ? "secondary" : "primary"}
            disabled={!file || (!!preview && (preview.needsMapping || stale) && !complete)}
            loading={busy && !ready}
            onClick={() => call("preview")}
          >
            {t("preview")}
          </Button>
          {ready ? (
            <Button loading={busy} onClick={() => call("commit")}>
              {t("commit")}
            </Button>
          ) : null}
        </div>
      </Card>
      {preview && !preview.needsMapping ? (
        <Card className="overflow-clip p-0 md:p-0">
          <div className="space-y-1 px-4 pt-4 pb-3 text-sm">
            <p className="font-medium text-ink-900">
              {t("summary", {
                rows: preview.rows,
                from: preview.periodFrom ? dmy(preview.periodFrom) : "—",
                to: preview.periodTo ? dmy(preview.periodTo) : "—",
              })}
            </p>
            {preview.alreadyImported ? <p className="text-danger-600">{t("already")}</p> : null}
            {preview.linkable ? <p className="text-info-600">{t("linkable", { n: preview.linkable })}</p> : null}
            {preview.unknownRefs.length ? (
              <p className="text-warning-700">
                {t("unknown", { refs: preview.unknownRefs.join(tc("listSeparator")) })}
              </p>
            ) : null}
            {preview.outside.map((x) => (
              <p key={x.employee} className="text-warning-700">
                {t("outside", { name: x.employee, n: x.punches })}
              </p>
            ))}
            {preview.errors.length ? (
              <p className="text-warning-700">{t("badRows", { n: preview.errors.length })}</p>
            ) : null}
          </div>
          {preview.problems.length === 0 ? (
            <EmptyState title={t("noProblems")} />
          ) : (
            <Table stack caption={t("problems")}>
              <THead>
                <tr>
                  <Th>{t("employee")}</Th>
                  <Th>{t("day")}</Th>
                  <Th>{t("first")}</Th>
                  <Th>{t("last")}</Th>
                  <Th>{t("problems")}</Th>
                </tr>
              </THead>
              <TBody>
                {preview.problems.map((p) => (
                  <Tr key={`${p.ref}-${p.workDate}`}>
                    <Td lead>{p.employee ?? <bdi dir="ltr">{p.ref}</bdi>}</Td>
                    <Td className="tabular" label={t("day")}>
                      <DateText value={p.workDate} />
                    </Td>
                    <Td className="tabular" label={t("first")}>
                      {p.first ? time.format(new Date(p.first)) : "—"}
                    </Td>
                    <Td className="tabular" label={t("last")}>
                      {p.last ? time.format(new Date(p.last)) : "—"}
                    </Td>
                    <Td className="text-sm" label={t("problems")}>
                      {p.problems.map((k) => tk(k)).join(tc("listSeparator"))}
                      {p.duplicates ? (
                        <span className="ms-1 text-xs text-ink-500">{t("duplicates", { n: p.duplicates })}</span>
                      ) : null}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      ) : null}
    </div>
  );
}
