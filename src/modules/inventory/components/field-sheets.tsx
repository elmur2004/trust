"use client";
/** The site store's forms besides a movement: ask for materials, transfer to another site, give a reason. */
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ApiResult } from "@/field/device";
import { sendOrQueue } from "@/field/send";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { formatQty, overPlanQty, sum, toBaseQty } from "@/lib/money";
import type { MaterialOption, PurchaseRequestRow, StoreRow } from "../repo";

type Failure = Extract<ApiResult<unknown>, { ok: false }>;
type Opt = MaterialOption & { label: string };
interface Line {
  key: string;
  material: Opt | null;
  unitId: string;
  qty: string;
  reason: string;
}

const emptyLine = (): Line => ({ key: crypto.randomUUID(), material: null, unitId: "", qty: "", reason: "" });

/** A returned request, ready to be corrected. */
function linesOf(r: PurchaseRequestRow, materials: MaterialOption[]): Line[] {
  return r.lines.map((l) => {
    const known = materials.find((m) => m.id === l.materialId) ?? {
      id: l.materialId,
      name: l.material,
      inPlan: false,
      onHand: "0.000",
      units: [{ id: l.unitId, name: l.unit, factor: "1" }],
    };
    return {
      key: crypto.randomUUID(),
      material: { ...known, label: known.name },
      unitId: l.unitId,
      qty: l.qty.replace(/\.?0+$/, ""),
      reason: l.reason ?? "",
    };
  });
}

/**
 * The quantity over what is left of the estimate for each line, from what the phone holds, so the reason is asked
 * before a request is queued without signal. The server decides again when it arrives.
 */
function overLines(lines: Line[], rows: StoreRow[] | null) {
  const asked = new Map<string, string[]>();
  return lines.map((l) => {
    const unit = l.material?.units.find((u) => u.id === l.unitId);
    if (!rows || !l.material || !unit || !(Number(l.qty) > 0)) return null;
    const list = [...(asked.get(l.material.id) ?? []), toBaseQty(l.qty, unit.factor).toString()];
    asked.set(l.material.id, list);
    const row = rows.find((r) => r.materialId === l.material!.id);
    const over = overPlanQty({
      netReceived: row?.received ?? "0",
      qtyBase: sum(list),
      revisedQty: row?.revised ?? null,
    });
    return over.gt(0) ? over.toFixed(3) : null;
  });
}

export function RequestSheet({
  projectId,
  editing,
  materials,
  rows,
  search,
  onClose,
  onDone,
}: {
  projectId: string;
  /** A returned request being corrected. */
  editing: PurchaseRequestRow | null;
  materials: MaterialOption[];
  rows: StoreRow[] | null;
  search: (q: string) => Promise<MaterialOption[]>;
  onClose: () => void;
  onDone: (queued: boolean) => void;
}) {
  const ts = useTranslations("stock");
  const tf = useTranslations("fieldStore");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const errorText = useErrorText();
  const [lines, setLines] = useState<Line[]>(() => (editing ? linesOf(editing, materials) : [emptyLine()]));
  const [neededBy, setNeededBy] = useState(editing?.neededBy ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationId, setMutationId] = useState(() => crypto.randomUUID());
  const over = overLines(lines, rows).map((q, i) => q ?? refused[lines[i]!.material?.id ?? ""] ?? null);
  const set = (key: string, patch: Partial<Line>) => {
    setLines((xs) => xs.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setMutationId(crypto.randomUUID());
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.some((l) => !l.material)) return setError(ts("chooseMaterial"));
    if (lines.some((l) => !(Number(l.qty) > 0))) return setError(te("QTY_POSITIVE"));
    if (lines.some((l, i) => over[i] && !l.reason.trim())) return setError(ts("lineReason"));
    setBusy(true);
    setError(null);
    const sent = await sendOrQueue<{ requestId: string }>([
      {
        url: editing ? `/api/v1/field/purchase-requests/${editing.id}` : "/api/v1/field/purchase-requests",
        body: {
          projectId,
          clientMutationId: mutationId,
          neededBy: neededBy || null,
          note: note.trim() || null,
          lines: lines.map((l) => ({
            materialId: l.material!.id,
            qty: l.qty,
            unitId: l.unitId,
            reason: l.reason.trim() || null,
          })),
        },
        label: `${tf("request")} — ${lines.map((l) => l.material!.name).join("، ")}`,
      },
    ]);
    setBusy(false);
    if (sent.queued) return onDone(true);
    const r = sent.result;
    if (r.ok) return onDone(false);
    const details = Array.isArray(r.details) ? (r.details as { materialId?: string; overQty?: string }[]) : [];
    const o = details.find((d) => d.overQty && d.materialId);
    if (o) setRefused((x) => ({ ...x, [o.materialId!]: o.overQty! }));
    setError(errorText(r as Failure));
  };

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{editing ? tf("editRequest") : tf("request")}</SheetTitle>
          <SheetDescription>{editing?.decisionNote ?? tf("requestHint")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form className="space-y-4" onSubmit={submit} noValidate>
            {lines.map((l, i) => (
              <fieldset key={l.key} className="space-y-3 rounded-2xl border border-ink-200 p-3">
                <legend className="px-1 text-xs text-ink-500">{tf("lineNo", { n: i + 1 })}</legend>
                <div className="space-y-2">
                  <label htmlFor={`rq-mat-${l.key}`} className="text-sm font-medium text-ink-700">
                    {ts("material")}
                  </label>
                  <Combobox<Opt>
                    id={`rq-mat-${l.key}`}
                    value={l.material}
                    onChange={(m) => set(l.key, { material: m, unitId: m?.units[0]?.id ?? "" })}
                    search={async (q) => (await search(q)).map((m) => ({ ...m, label: m.name }))}
                    placeholder={ts("searchMaterial")}
                    emptyText={tc("noResults")}
                    loadingText={tc("searching")}
                    clearLabel={tc("clear")}
                    inputClassName="h-12 text-base"
                  />
                </div>
                <div className="phone-pair gap-3 sm:grid-cols-2">
                  <Field id={`rq-qty-${l.key}`} label={ts("qty")}>
                    <Input
                      id={`rq-qty-${l.key}`}
                      dir="ltr"
                      inputMode="decimal"
                      className="h-12 text-base"
                      value={l.qty}
                      onChange={(e) => set(l.key, { qty: normalizeNumberInput(e.target.value) })}
                    />
                  </Field>
                  <Field id={`rq-unit-${l.key}`} label={ts("unit")}>
                    <NativeSelect
                      id={`rq-unit-${l.key}`}
                      className="h-12 text-base"
                      value={l.unitId}
                      onChange={(e) => set(l.key, { unitId: e.target.value })}
                    >
                      {(l.material?.units ?? []).map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                </div>
                {over[i] ? (
                  <Field
                    id={`rq-reason-${l.key}`}
                    label={ts("lineReason")}
                    hint={ts("overPlan", { qty: formatQty(over[i]!) })}
                  >
                    <Textarea
                      id={`rq-reason-${l.key}`}
                      rows={2}
                      maxLength={500}
                      value={l.reason}
                      onChange={(e) => set(l.key, { reason: e.target.value })}
                    />
                  </Field>
                ) : null}
                {lines.length > 1 ? (
                  <Button
                    type="button"
                    variant="quiet-danger"
                    className="min-h-11"
                    onClick={() => setLines((xs) => xs.filter((x) => x.key !== l.key))}
                  >
                    <Trash2 aria-hidden />
                    {tf("removeLine", { n: i + 1 })}
                  </Button>
                ) : null}
              </fieldset>
            ))}
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 w-full"
              onClick={() => setLines((xs) => [...xs, emptyLine()])}
            >
              <Plus aria-hidden />
              {ts("addMaterial")}
            </Button>
            <Field id="rq-needed" label={ts("neededBy")}>
              <DateInput id="rq-needed" value={neededBy} onValueChange={setNeededBy} />
            </Field>
            <Field id="rq-note" label={ts("note")}>
              <Textarea id="rq-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <InlineError error={error} />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {editing ? tf("sendAgain") : tf("sendRequest")}
            </Button>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

export function TransferSheet({
  projectId,
  materials,
  targets,
  onClose,
  onDone,
}: {
  projectId: string;
  materials: MaterialOption[];
  targets: { id: string; name: string; code: string }[];
  onClose: () => void;
  onDone: (queued: boolean) => void;
}) {
  const ts = useTranslations("stock");
  const tf = useTranslations("fieldStore");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const errorText = useErrorText();
  const held = materials.filter((m) => Number(m.onHand) > 0);
  const [materialId, setMaterialId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [qty, setQty] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationId] = useState(() => crypto.randomUUID());
  const material = held.find((m) => m.id === materialId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!material) return setError(ts("chooseMaterial"));
    if (!(Number(qty) > 0)) return setError(te("QTY_POSITIVE"));
    if (!to) return setError(ts("toProject"));
    setBusy(true);
    setError(null);
    const sent = await sendOrQueue([
      {
        url: "/api/v1/field/stock/transfers",
        body: {
          fromProjectId: projectId,
          toProjectId: to,
          materialId,
          qty,
          unitId,
          reason: reason.trim() || null,
          clientMutationId: mutationId,
        },
        label: `${tf("transfer")} — ${material.name} ${formatQty(qty)}`,
      },
    ]);
    setBusy(false);
    if (sent.queued) return onDone(true);
    if (sent.result.ok) return onDone(false);
    setError(errorText(sent.result as Failure));
  };

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{ts("transferTitle")}</SheetTitle>
          <SheetDescription>{ts("transferHint")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form className="space-y-4" onSubmit={submit} noValidate>
            <Field id="tr-mat" label={ts("material")} hint={held.length ? undefined : tf("nothingToTransfer")}>
              <NativeSelect
                id="tr-mat"
                className="h-12 text-base"
                value={materialId}
                onChange={(e) => {
                  setMaterialId(e.target.value);
                  setUnitId(held.find((m) => m.id === e.target.value)?.units[0]?.id ?? "");
                }}
              >
                <option value="">{ts("chooseMaterial")}</option>
                {held.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} — {formatQty(m.onHand)} {m.units[0]?.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="phone-pair gap-3 sm:grid-cols-2">
              <Field id="tr-qty" label={ts("qty")}>
                <Input
                  id="tr-qty"
                  dir="ltr"
                  inputMode="decimal"
                  className="h-12 text-base"
                  value={qty}
                  onChange={(e) => setQty(normalizeNumberInput(e.target.value))}
                />
              </Field>
              <Field id="tr-unit" label={ts("unit")}>
                <NativeSelect
                  id="tr-unit"
                  className="h-12 text-base"
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                >
                  {(material?.units ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Field id="tr-to" label={ts("toProject")}>
              <NativeSelect id="tr-to" className="h-12 text-base" value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">—</option>
                {targets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="tr-reason" label={ts("note")}>
              <Textarea
                id="tr-reason"
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <InlineError error={error} />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {tf("transfer")}
            </Button>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

export function ReasonSheet({
  title,
  label,
  note,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  note: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<string | null>;
}) {
  const tc = useTranslations("common");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{note}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(await onSubmit(reason));
              setBusy(false);
            }}
          >
            <Field id="rj-reason" label={label}>
              <Textarea
                id="rj-reason"
                rows={3}
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <InlineError error={error} />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {title}
            </Button>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
