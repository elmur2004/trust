"use client";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { formatQty } from "@/lib/money";
import type { MaterialOption } from "../repo";

export type FormType =
  "RECEIPT" | "ISSUE" | "RETURN_FROM_WORKER" | "RETURN_TO_SUPPLIER" | "WRITE_OFF" | "ADJUST_IN" | "ADJUST_OUT";

export interface MovementPayload {
  projectId: string;
  type: FormType;
  materialId: string;
  qty: string;
  unitId: string;
  unitCost?: string | null;
  supplierId?: string | null;
  clientSupplied?: boolean;
  contractorId?: string | null;
  reason?: string | null;
  varianceReason?: string | null;
  clientMutationId: string;
}

export type MovementOutcome = { movementId: string; status: string; overQty: string | null };

type Party = { id: string; name: string };
type MatOpt = MaterialOption & { label: string };

/**
 * One form for every single-material movement. An over-plan receipt comes back as 422 OVER_PLAN_REASON with the
 * over quantity: the form then asks for the reason and resubmits with the SAME clientMutationId.
 */
export function MovementForm({
  projectId,
  types,
  initialType,
  searchMaterials,
  suppliers,
  contractors,
  submit,
  onDone,
  onCancel,
  showCost,
  big,
  offlineOk,
}: {
  projectId: string;
  types: FormType[];
  initialType?: FormType;
  searchMaterials: (q: string) => Promise<MaterialOption[]>;
  suppliers: Party[];
  contractors: Party[];
  submit: (
    p: MovementPayload,
    meta: { materialName: string; unitName: string },
  ) => Promise<ActionResult<MovementOutcome>>;
  onDone: (r: MovementOutcome) => void;
  onCancel?: () => void;
  showCost?: boolean;
  big?: boolean;
  /** The caller queues the movement in the outbox when offline (field app). */
  offlineOk?: boolean;
}) {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const tf = useTranslations("fieldStore");
  const te = useTranslations("errors");
  const errorText = useErrorText();
  const uid = useId();
  const [type, setType] = useState<FormType>(initialType ?? types[0]!);
  const [material, setMaterial] = useState<MatOpt | null>(null);
  const [unitId, setUnitId] = useState("");
  const [qty, setQty] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [clientSupplied, setClientSupplied] = useState(false);
  const [contractorId, setContractorId] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [reason, setReason] = useState("");
  const [overQty, setOverQty] = useState<string | null>(null);
  const [varianceReason, setVarianceReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationId, setMutationId] = useState(() => crypto.randomUUID());
  const [planList, setPlanList] = useState<MaterialOption[]>([]);

  useEffect(() => {
    let live = true;
    searchMaterials("")
      .then((r) => live && setPlanList(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [searchMaterials]);

  // a new attempt after editing the form is a new operation
  const touched = () => {
    setOverQty(null);
    setMutationId(crypto.randomUUID());
  };

  const pick = (m: MaterialOption | null) => {
    setMaterial(m ? { ...m, label: m.name } : null);
    setUnitId(m?.units[0]?.id ?? "");
    touched();
  };

  const needsSupplier = type === "RECEIPT" || type === "RETURN_TO_SUPPLIER";
  const needsWorker = type === "ISSUE" || type === "RETURN_FROM_WORKER";
  const needsReason =
    type === "WRITE_OFF" || type === "ADJUST_IN" || type === "ADJUST_OUT" || type === "RETURN_TO_SUPPLIER";
  const hint = {
    RECEIPT: "receiptHint",
    ISSUE: "issueHint",
    RETURN_FROM_WORKER: "returnHint",
    WRITE_OFF: "writeOffHint",
  } as const;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!material) return setError(t("chooseMaterial"));
    if (overQty && varianceReason.trim().length < 3) return setError(t("varianceReason"));
    // validate here too: offline, the movement is queued and the server only sees it much later
    if (!(Number(qty) > 0)) return setError(te("QTY_POSITIVE"));
    if (!unitId) return setError(t("unit"));
    if (needsSupplier && !clientSupplied && !supplierId) return setError(te("SUPPLIER_REQUIRED"));
    if (needsWorker && !contractorId && !reason.trim()) return setError(te("RECIPIENT_REQUIRED"));
    if (
      (type === "WRITE_OFF" || type === "ADJUST_IN" || type === "ADJUST_OUT" || type === "RETURN_TO_SUPPLIER") &&
      !reason.trim()
    )
      return setError(te("REASON_REQUIRED"));
    if (!offlineOk && typeof navigator !== "undefined" && navigator.onLine === false)
      return setError(errorText({ ok: false, code: "OFFLINE", messageAr: "" }));
    setBusy(true);
    setError(null);
    try {
      const unitName = material.units.find((u) => u.id === unitId)?.name ?? "";
      const r = await submit(
        {
          projectId,
          type,
          materialId: material.id,
          qty,
          unitId,
          unitCost: showCost && type === "RECEIPT" && unitCost && !clientSupplied ? unitCost : null,
          supplierId: needsSupplier && !clientSupplied ? supplierId || null : null,
          clientSupplied: type === "RECEIPT" ? clientSupplied : false,
          contractorId: needsWorker ? contractorId || null : null,
          reason: reason || null,
          varianceReason: overQty ? varianceReason || null : null,
          clientMutationId: mutationId,
        },
        { materialName: material.name, unitName },
      );
      if (r.ok) {
        onDone(r.data);
        return;
      }
      const over = Array.isArray(r.details)
        ? (r.details as { message?: string; overQty?: string }[]).find((d) => d.message === "OVER_PLAN_REASON")
        : undefined;
      if (over?.overQty) {
        setOverQty(over.overQty);
        if (overQty) setError(errorText(r));
      } else setError(errorText(r));
    } finally {
      setBusy(false);
    }
  };

  const ctl = big ? "h-12 text-base" : undefined;
  return (
    <form onSubmit={send} className="space-y-4" noValidate>
      {types.length > 1 ? (
        <Field id={`${uid}-type`} label={t("movementType")}>
          <NativeSelect
            id={`${uid}-type`}
            className={ctl}
            value={type}
            onChange={(e) => {
              setType(e.target.value as FormType);
              touched();
            }}
          >
            {types.map((x) => (
              <option key={x} value={x}>
                {t(`types.${x}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {type in hint ? <p className="text-sm text-ink-500">{tf(hint[type as keyof typeof hint])}</p> : null}

      <div className="space-y-2">
        <label htmlFor={`${uid}-mat`} className="text-sm font-medium text-ink-700">
          {t("material")}
        </label>
        {!material && planList.length ? (
          <ul aria-label={t("planMaterials")} className="flex flex-wrap gap-2">
            {planList.slice(0, 12).map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => pick(m)}
                  className={`${big ? "min-h-12 px-4" : "min-h-10 px-3"} rounded-full border border-ink-200 bg-surface text-sm text-ink-700 hover:border-ink-950`}
                >
                  {m.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <Combobox<MatOpt>
          id={`${uid}-mat`}
          value={material}
          onChange={(m) => pick(m)}
          search={async (q) =>
            (await searchMaterials(q)).map((m) => ({
              ...m,
              label: m.name,
              hint: m.inPlan ? t("planMaterials") : undefined,
            }))
          }
          placeholder={t("searchMaterial")}
          emptyText={tc("noResults")}
          loadingText={tc("searching")}
          clearLabel={tc("clear")}
          inputClassName={ctl}
        />
      </div>

      <div className="phone-pair gap-3 sm:grid-cols-2">
        <Field id={`${uid}-qty`} label={t("qty")}>
          <Input
            id={`${uid}-qty`}
            className={ctl}
            required
            dir="ltr"
            inputMode="decimal"
            value={qty}
            onChange={(e) => {
              setQty(normalizeNumberInput(e.target.value));
              touched();
            }}
          />
        </Field>
        <Field id={`${uid}-unit`} label={t("unit")}>
          <NativeSelect
            id={`${uid}-unit`}
            className={ctl}
            value={unitId}
            onChange={(e) => (setUnitId(e.target.value), touched())}
          >
            {(material?.units ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {type === "RECEIPT" ? (
        <label className={`flex items-center gap-3 text-sm text-ink-700 ${big ? "min-h-12" : "min-h-10"}`}>
          <Checkbox
            className={big ? "size-6" : undefined}
            checked={clientSupplied}
            onChange={(e) => (setClientSupplied(e.target.checked), touched())}
          />
          {t("clientSupplied")}
        </label>
      ) : null}
      {needsSupplier && !clientSupplied ? (
        <Field id={`${uid}-sup`} label={t("supplier")}>
          <NativeSelect
            id={`${uid}-sup`}
            className={ctl}
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
          >
            <option value="">—</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {needsWorker ? (
        <Field id={`${uid}-ctr`} label={t("contractor")}>
          <NativeSelect
            id={`${uid}-ctr`}
            className={ctl}
            value={contractorId}
            onChange={(e) => setContractorId(e.target.value)}
          >
            <option value="">—</option>
            {contractors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {showCost && type === "RECEIPT" && !clientSupplied ? (
        <Field id={`${uid}-cost`} label={t("unitCost")}>
          <Input
            id={`${uid}-cost`}
            className={ctl}
            dir="ltr"
            inputMode="decimal"
            value={unitCost}
            onChange={(e) => setUnitCost(normalizeNumberInput(e.target.value))}
          />
        </Field>
      ) : null}
      {needsReason || needsWorker ? (
        <Field id={`${uid}-reason`} label={needsWorker ? t("recipient") : t("reason")}>
          <Textarea
            id={`${uid}-reason`}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </Field>
      ) : null}

      {overQty ? (
        <div role="alert" className="space-y-2 rounded-xl bg-warning-50 p-3">
          <p className="text-sm font-medium text-warning-700">{t("overPlan", { qty: formatQty(overQty) })}</p>
          <Field id={`${uid}-var`} label={t("varianceReason")}>
            <Textarea
              id={`${uid}-var`}
              rows={2}
              required
              autoFocus
              value={varianceReason}
              onChange={(e) => setVarianceReason(e.target.value)}
              maxLength={500}
            />
          </Field>
        </div>
      ) : null}

      <InlineError error={error} />
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            {tc("cancel")}
          </Button>
        ) : null}
        <Button type="submit" loading={busy} size={big ? "lg" : undefined} className={big ? "w-full" : undefined}>
          {t("record")}
        </Button>
      </div>
    </form>
  );
}
