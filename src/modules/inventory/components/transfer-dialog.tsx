"use client";
/** Office transfer between two site stores: from a project's store tab, or from /inventory (choose the source). */
import { ArrowLeftRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { createTransferAction, searchMaterialsAction } from "../actions";
import { holdings } from "../holdings";
import type { MaterialOption } from "../repo";
import { MaterialPicker } from "./material-picker";

type Site = { id: string; code: string; name: string };

export function TransferDialog({
  from,
  sources,
  targets,
  onClose,
}: {
  /** The source site; without it the dialog asks, from `sources`. */
  from?: string;
  sources?: Site[];
  targets: Site[];
  onClose: () => void;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [source, setSource] = useState(from ?? "");
  const [to, setTo] = useState("");
  const [material, setMaterial] = useState<MaterialOption | null>(null);
  const [unitId, setUnitId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  // one operation per form: pressing twice (or a lost answer) moves the stock once
  const [mutationId, setMutationId] = useState(() => crypto.randomUUID());
  const [held, setHeld] = useState<{ site: string; list: MaterialOption[] } | null>(null);
  const list = held?.site === source ? held.list : null;

  useEffect(() => {
    if (!source) return;
    let live = true;
    searchMaterialsAction({ projectId: source })
      .then((r) => live && setHeld({ site: source, list: r.ok ? r.data : [] }))
      .catch(() => live && setHeld({ site: source, list: [] }));
    return () => {
      live = false;
    };
  }, [source]);
  const search = useCallback(async (q: string) => holdings(list ?? [], q), [list]);
  const touched = () => setMutationId(crypto.randomUUID());

  const site = (s: Site) => (
    <option key={s.id} value={s.id}>
      {s.code} — {s.name}
    </option>
  );
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("transferTitle")}</DialogTitle>
        <DialogDescription>{t("transferHint")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!source || !to) return setError(t("toProject"));
            if (!material) return setError(t("materialRequired"));
            if (!(Number(qty) > 0)) return setError(te("QTY_POSITIVE"));
            run(
              () =>
                createTransferAction({
                  fromProjectId: source,
                  toProjectId: to,
                  materialId: material.id,
                  qty,
                  unitId,
                  reason: reason || null,
                  clientMutationId: mutationId,
                }),
              () => {
                toast.success(t("transferred"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          {from ? null : (
            <Field id="tr-from" label={t("fromProject")}>
              <NativeSelect
                id="tr-from"
                required
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setMaterial(null);
                  setUnitId("");
                  if (to === e.target.value) setTo("");
                  touched();
                }}
              >
                <option value="">—</option>
                {(sources ?? []).map(site)}
              </NativeSelect>
            </Field>
          )}
          <Field id="tr-to" label={t("toProject")}>
            <NativeSelect id="tr-to" required value={to} onChange={(e) => (setTo(e.target.value), touched())}>
              <option value="">—</option>
              {targets.filter((p) => p.id !== source).map(site)}
            </NativeSelect>
          </Field>
          <div className="space-y-1.5">
            <label htmlFor="tr-mat" className="text-sm font-medium text-ink-700">
              {t("material")}
            </label>
            <MaterialPicker
              id="tr-mat"
              showOnHand
              search={search}
              value={material}
              onChange={(m) => {
                setMaterial(m);
                setUnitId(m?.units[0]?.id ?? "");
                touched();
              }}
            />
            {list && !holdings(list, "").length ? (
              <p className="text-sm text-warning-700">{t("nothingToTransfer")}</p>
            ) : null}
          </div>
          <div className="phone-pair gap-3 sm:grid-cols-2">
            <Field id="tr-qty" label={t("qty")}>
              <Input
                id="tr-qty"
                required
                dir="ltr"
                inputMode="decimal"
                value={qty}
                onChange={(e) => (setQty(normalizeNumberInput(e.target.value)), touched())}
              />
            </Field>
            <Field id="tr-unit" label={t("unit")}>
              <NativeSelect id="tr-unit" value={unitId} onChange={(e) => (setUnitId(e.target.value), touched())}>
                {(material?.units ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field id="tr-reason" label={`${t("reason")} (${tc("optional")})`}>
            <Input
              id="tr-reason"
              value={reason}
              onChange={(e) => (setReason(e.target.value), touched())}
              maxLength={500}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("transfer")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** /inventory's transfer button. */
export function NewTransfer({ label, sources, targets }: { label: string; sources: Site[]; targets: Site[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <ArrowLeftRight aria-hidden />
        {label}
      </Button>
      {open ? <TransferDialog sources={sources} targets={targets} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
