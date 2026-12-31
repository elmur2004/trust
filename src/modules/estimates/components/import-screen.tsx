"use client";
/**
 * One way in for the workbooks an office keeps: an estimate becomes an estimate or a template here, a take-off starts a
 * new estimate that opens measured. Which of the two a file is, it says itself. Everything read is shown before
 * anything is written.
 */
import { FileSpreadsheet } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { FileInput } from "@/components/ui/file-input";
import { Field } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { ImportEstimate, type ImportTarget } from "./import-estimate";
import { NewEstimateForm } from "./new-estimate-form";
import { FoundInFile, useWorkbook, type ReadFile } from "./takeoff/import";

const KINDS = ["ESTIMATE", "TAKEOFF"] as const;

export function ImportScreen({
  regions,
  templates,
  canCreateClient,
  initialTarget,
}: {
  regions: { id: string; nameAr: string }[];
  templates: { id: string; title: string }[];
  canCreateClient: boolean;
  initialTarget: ImportTarget;
}) {
  const t = useTranslations("estimates.import");
  const send = useWorkbook();
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<ReadFile | null>(null);
  const [as, setAs] = useState<ReadFile["kind"]>("ESTIMATE");
  const [error, setError] = useState<string | null>(null);
  const [reading, startRead] = useTransition();

  const read = (sheet?: string) =>
    startRead(async () => {
      if (!file) return;
      setError(null);
      const r = await send<ReadFile>(file, sheet ? { sheet } : {});
      if ("error" in r) return setError(r.error);
      setRes(r.data);
      if (!sheet) setAs(r.data.kind);
    });
  const takeoff = file && res?.takeoff ? { name: file.name, file: res.takeoff } : null;

  return (
    <div className="space-y-6" aria-busy={reading || undefined}>
      <Card>
        <form
          className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start"
          onSubmit={(e) => {
            e.preventDefault();
            read();
          }}
        >
          <Field id="ie-file" label={t("file")} hint={t("fileHint")}>
            <FileInput
              id="ie-file"
              accept=".xlsx,.csv"
              file={file}
              onFile={(f) => {
                setFile(f);
                setRes(null);
                setError(null);
              }}
            />
          </Field>
          <Button
            type="submit"
            variant={res ? "secondary" : "primary"}
            className="md:mt-7 md:h-11"
            disabled={!file}
            loading={reading}
          >
            <FileSpreadsheet aria-hidden />
            {t("read")}
          </Button>
        </form>
        {error ? (
          <div className="mt-4">
            <InlineError error={error} />
          </div>
        ) : null}
        {res?.estimate && res.takeoff ? (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-ink-200 pt-4">
            <p className="text-sm text-ink-700">{t("both")}</p>
            <div role="group" aria-label={t("both")} className="flex flex-wrap gap-1">
              {KINDS.map((k) => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={as === k ? "tonal" : "ghost"}
                  aria-pressed={as === k}
                  onClick={() => setAs(k)}
                >
                  {t(`kinds.${k}`)}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      {file && res?.estimate && as === "ESTIMATE" ? (
        <ImportEstimate
          file={file}
          estimate={res.estimate}
          takeoff={takeoff}
          regions={regions}
          canCreateClient={canCreateClient}
          initialTarget={initialTarget}
          reading={reading}
          onSheet={read}
        />
      ) : null}
      {takeoff && as === "TAKEOFF" ? (
        <>
          <Card aria-live="polite">
            <FoundInFile file={takeoff.file} />
          </Card>
          <Card role="region" aria-labelledby="start-title" className="space-y-4">
            <div className="max-w-prose">
              <h2 id="start-title" className="font-display text-lg text-ink-900">
                {t("startTitle")}
              </h2>
              <p className="mt-1 text-sm text-ink-500">{t("startHint")}</p>
            </div>
            <NewEstimateForm
              regions={regions}
              templates={templates}
              canCreateClient={canCreateClient}
              takeoff={takeoff}
            />
          </Card>
        </>
      ) : null}
    </div>
  );
}
