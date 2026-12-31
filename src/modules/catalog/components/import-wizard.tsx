"use client";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FileInput } from "@/components/ui/file-input";
import { Field, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useErrorText } from "@/lib/actions/use-action";
import type { ImportSummary } from "../import/service";

type Kind = "materials" | "items" | "bom";
interface Result {
  headers: string[];
  fields: { key: string; required: boolean }[];
  mapping: Record<string, number | null>;
  preview: string[][];
  summary: ImportSummary;
}

export function ImportWizard() {
  const t = useTranslations("catalog.import");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const errorText = useErrorText();
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("materials");
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null> | null>(null);
  const [validOnly, setValidOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (commit: boolean, map = mapping) =>
    start(async () => {
      if (!file) return;
      setError(null);
      const fd = new FormData();
      fd.set("file", file);
      fd.set("kind", kind);
      fd.set("commit", commit ? "1" : "0");
      fd.set("validOnly", validOnly ? "1" : "0");
      if (map) fd.set("mapping", JSON.stringify(map));
      const r = await fetch("/api/catalog/import", { method: "POST", body: fd });
      const body = await r.json();
      if (!body.ok) {
        setError(errorText(body));
        return;
      }
      setRes(body.data);
      setMapping(body.data.mapping);
      if (body.data.summary.committed) {
        toast.success(t("done"));
        router.refresh();
      }
    });

  const s = res?.summary;
  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)_auto] md:items-end">
          <Field id="imp-kind" label={t("kind")}>
            <NativeSelect
              id="imp-kind"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Kind);
                setRes(null);
                setMapping(null);
              }}
            >
              {(["materials", "items", "bom"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="imp-file" label={t("file")} hint={t("fileHint")}>
            <FileInput
              id="imp-file"
              accept=".xlsx,.csv"
              file={file}
              onFile={(f) => {
                setFile(f);
                setRes(null);
                setMapping(null);
              }}
            />
          </Field>
          <Button disabled={!file} loading={pending && !res} onClick={() => send(false, null)}>
            <FileSpreadsheet aria-hidden />
            {t("dryRun")}
          </Button>
        </div>
        <div className="mt-4">
          <InlineError error={error} />
        </div>
      </Card>

      {res && mapping ? (
        <Card className="space-y-4">
          <h2 className="font-display text-lg text-ink-900">{t("mapping")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {res.fields.map((f) => (
              <Field key={f.key} id={`map-${f.key}`} label={`${t(`fields.${f.key}`)}${f.required ? " *" : ""}`}>
                <NativeSelect
                  id={`map-${f.key}`}
                  value={mapping[f.key] ?? ""}
                  onChange={(e) =>
                    setMapping({ ...mapping, [f.key]: e.target.value === "" ? null : Number(e.target.value) })
                  }
                >
                  <option value="">{t("notMapped")}</option>
                  {res.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `#${i + 1}`}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ))}
          </div>
          <div className="flex justify-end">
            <Button variant="secondary" loading={pending} onClick={() => send(false)}>
              {t("dryRun")}
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer text-sm text-ink-500">{t("preview")}</summary>
            <Table caption={t("preview")}>
              <THead>
                <tr>
                  {res.headers.map((h, i) => (
                    <Th key={i}>{h}</Th>
                  ))}
                </tr>
              </THead>
              <TBody>
                {res.preview.map((r, i) => (
                  <Tr key={i}>
                    {res.headers.map((_, j) => (
                      <Td key={j}>{r[j]}</Td>
                    ))}
                  </Tr>
                ))}
              </TBody>
            </Table>
          </details>
        </Card>
      ) : null}

      {s ? (
        <Card className="space-y-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-lg text-ink-900" data-testid="import-summary">
              {t("summary", { valid: s.validRows, rows: s.rows })}
            </p>
            <StatusChip tone="success">{t("willCreate", { n: s.create })}</StatusChip>
            <StatusChip tone="info">{t("willUpdate", { n: s.update })}</StatusChip>
            <StatusChip tone="gold">{t("willPrice", { n: s.prices })}</StatusChip>
            {s.converted ? <StatusChip tone="info">{t("converted", { n: s.converted })}</StatusChip> : null}
            {s.committed ? <StatusChip tone="success">{t("done")}</StatusChip> : null}
          </div>
          {s.createSuppliers.length ? (
            <p className="text-sm text-ink-700">
              {t("newSuppliers", { list: s.createSuppliers.join(tc("listSeparator")) })}
            </p>
          ) : null}
          {s.createCategories.length ? (
            <p className="text-sm text-ink-700">
              {t("newCategories", { list: s.createCategories.join(tc("listSeparator")) })}
            </p>
          ) : null}
          {s.errors.length ? (
            <section>
              <h3 className="mb-2 text-sm font-medium text-danger-600">{t("errorsTitle", { n: s.errors.length })}</h3>
              <div
                className="max-h-80 overflow-y-auto [--head-top:0px]"
                tabIndex={0}
                role="region"
                aria-label={t("errorsTitle", { n: s.errors.length })}
              >
                <Table stack caption={t("errorsTitle", { n: s.errors.length })}>
                  <THead>
                    <tr>
                      <Th numeric>{t("row")}</Th>
                      <Th>{t("column")}</Th>
                      <Th>{t("problem")}</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {s.errors.slice(0, 300).map((e, i) => (
                      <Tr key={i}>
                        <Td numeric label={t("row")}>
                          {e.row}
                        </Td>
                        <Td label={t("column")}>{t.has(`fields.${e.column}`) ? t(`fields.${e.column}`) : e.column}</Td>
                        <Td className="text-danger-600" label={t("problem")} full>
                          {te.has(e.code) ? te(e.code) : e.code}
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
            </section>
          ) : (
            <p className="text-sm text-success-600">{t("noErrors")}</p>
          )}
          {!s.committed ? (
            <div className="flex flex-wrap items-center justify-end gap-4">
              {s.errors.length ? (
                <label className="flex items-center gap-2 text-sm text-ink-700">
                  <Checkbox checked={validOnly} onChange={(e) => setValidOnly(e.target.checked)} />
                  {t("validOnly")}
                </label>
              ) : null}
              <Button
                loading={pending}
                disabled={s.validRows === 0 || (s.errors.length > 0 && !validOnly)}
                onClick={() => send(true)}
              >
                <Upload aria-hidden />
                {t("commit")}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
