"use client";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Field, Input } from "@/components/ui/input";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { useActionRunner } from "@/lib/actions/use-action";
import { searchItemsAction, setItemBundlesAction } from "../actions";
import type { ItemDetail } from "../repo";

type ItemOption = ComboOption & { unitName: string };

/** "بند بياخد معاه": the items the estimate editor suggests with this one, each with its quantity per unit. */
export function RelatedEditor({ item, canEdit, onSaved }: { item: ItemDetail; canEdit: boolean; onSaved: () => void }) {
  const t = useTranslations("catalog.items");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [rows, setRows] = useState(item.bundles);
  const taken = rows.map((r) => r.childItemId).join(",");
  const search = useCallback(
    async (q: string): Promise<ItemOption[]> => {
      const r = await searchItemsAction({ q, limit: 20 });
      const skip = new Set([item.id, ...taken.split(",")]);
      return r.ok ? r.data.filter((o) => !skip.has(o.id)) : [];
    },
    [item.id, taken],
  );
  return (
    <>
      <SheetBody>
        <p className="text-sm text-ink-500">{t("relatedHint")}</p>
        {rows.length === 0 ? <p className="text-sm text-ink-700">{t("relatedEmpty")}</p> : null}
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li
              key={r.childItemId}
              className="rounded-panel bg-surface-2 p-3 ring-1 ring-ink-200"
              data-testid="bundle-row"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-ink-900">
                  {r.childName} <span className="text-xs font-normal text-ink-500">({r.unitName})</span>
                  {!r.childActive ? <StatusChip className="ms-2">{tc("archived")}</StatusChip> : null}
                </p>
                {canEdit ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${tc("remove")} — ${r.childName}`}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                ) : null}
              </div>
              <Field id={`rel-${i}`} label={t("ratio")} className="mt-2 max-w-48">
                <Input
                  id={`rel-${i}`}
                  value={r.qtyRatio}
                  inputMode="decimal"
                  dir="ltr"
                  className="text-start tabular"
                  disabled={!canEdit}
                  onChange={(e) =>
                    setRows((rs) => rs.map((x, j) => (j === i ? { ...x, qtyRatio: e.target.value } : x)))
                  }
                />
              </Field>
            </li>
          ))}
        </ul>
        {canEdit ? (
          <Combobox<ItemOption>
            value={null}
            aria-label={t("addRelated")}
            placeholder={`+ ${t("addRelated")}`}
            emptyText={tc("noResults")}
            loadingText={tc("searching")}
            search={search}
            onChange={(o) => {
              if (!o) return;
              setRows((rs) => [
                ...rs,
                {
                  childItemId: o.id,
                  childName: o.label,
                  childCode: null,
                  unitName: o.unitName,
                  qtyRatio: "1",
                  childActive: true,
                },
              ]);
            }}
          />
        ) : null}
        <InlineError error={error} />
      </SheetBody>
      {canEdit ? (
        <SheetFooter>
          <Button
            loading={pending}
            onClick={() =>
              run(
                () =>
                  setItemBundlesAction({
                    itemId: item.id,
                    bundles: rows.map((r) => ({ childItemId: r.childItemId, qtyRatio: r.qtyRatio })),
                  }),
                () => {
                  toast.success(t("relatedSaved"));
                  onSaved();
                },
                { inline: true },
              )
            }
          >
            {t("saveRelated")}
          </Button>
        </SheetFooter>
      ) : null}
    </>
  );
}
