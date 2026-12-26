"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { bulkAdjustFixedAction, previewFixedPricesAction } from "../actions";

type Preview = { pct: string; rows: { id: string; code: string | null; nameAr: string; from: string; to: string }[] };

/** +% on the FIXED items the list's filters find: preview old → new, untick any, apply. */
export function FixedBulkDialog({
  filter,
  onDone,
}: {
  filter: { q?: string; categoryId?: string; supplierId?: string };
  onDone: () => void;
}) {
  const t = useTranslations("catalog.items.fixedBulk");
  const tm = useTranslations("catalog.materials");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [pct, setPct] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  // one id per preview: a double click or a retry returns the first result (no compounding)
  const [mutationId, setMutationId] = useState("");
  const chosen = preview?.rows.filter((r) => !skip.has(r.id)) ?? [];
  return (
    <DialogContent closeLabel={tc("close")} className="sm:max-w-2xl">
      <DialogTitle>{t("title")}</DialogTitle>
      <DialogDescription>{t("hint")}</DialogDescription>
      <form
        className="mt-6 flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => previewFixedPricesAction({ ...filter, pct }),
            (rows) => {
              setPreview({ pct, rows });
              setSkip(new Set());
              setMutationId(crypto.randomUUID());
            },
            { inline: true },
          );
        }}
      >
        <Field id="fx-pct" label={tm("pct")} className="flex-1">
          <Input
            id="fx-pct"
            value={pct}
            onChange={(e) => {
              setPct(e.target.value);
              setPreview(null);
            }}
            inputMode="decimal"
            dir="ltr"
            className="text-start tabular"
            placeholder="7"
            required
            autoFocus
          />
        </Field>
        <Button type="submit" variant={preview ? "secondary" : "primary"} loading={pending && !preview}>
          {t("preview")}
        </Button>
      </form>
      <div className="mt-4 space-y-4" aria-live="polite">
        <InlineError error={error} />
        {preview && preview.rows.length === 0 ? <p className="text-sm text-ink-500">{t("none")}</p> : null}
        {preview && preview.rows.length > 0 ? (
          <>
            <Table stack caption={t("title")}>
              <THead>
                <tr>
                  <Th>{tc("name")}</Th>
                  <Th numeric>{t("oldPrice")}</Th>
                  <Th numeric>{t("newPrice")}</Th>
                </tr>
              </THead>
              <TBody>
                {preview.rows.map((r) => (
                  <Tr key={r.id}>
                    <Td lead>
                      <label className="flex items-center gap-2 pointer-coarse:min-h-11">
                        <Checkbox
                          checked={!skip.has(r.id)}
                          onChange={(e) => {
                            const n = new Set(skip);
                            if (e.target.checked) n.delete(r.id);
                            else n.add(r.id);
                            setSkip(n);
                          }}
                        />
                        {r.nameAr}
                      </label>
                    </Td>
                    <Td numeric label={t("oldPrice")}>
                      <MoneyText value={r.from} />
                    </Td>
                    <Td numeric label={t("newPrice")}>
                      <MoneyText value={r.to} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
            <div className="flex justify-end">
              <Button
                loading={pending}
                disabled={chosen.length === 0}
                onClick={() =>
                  run(
                    () =>
                      bulkAdjustFixedAction({
                        clientMutationId: mutationId,
                        pct: preview.pct,
                        items: chosen.map((r) => ({ id: r.id, from: r.from })),
                      }),
                    (res) => {
                      toast.success(t("done", { n: res.created }));
                      onDone();
                    },
                    { inline: true },
                  )
                }
              >
                {t("apply", { n: chosen.length })}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </DialogContent>
  );
}
