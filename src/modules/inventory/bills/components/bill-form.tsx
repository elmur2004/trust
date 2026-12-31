"use client";
/**
 * "فاتورة مورد جديدة": the paper (supplier, number, date, total, scan) and the supplier's receipts it charges for.
 * The server is the judge; what is left of the bill is shown while typing and may never go below zero.
 * With `credit` it is the supplier's credit note: the same paper over the goods they took back.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { FileUpload, type Attachment } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText, QtyText } from "@/components/trust/money-text";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { addQty, D, formatQty, moneyDiff, sum, zMoney } from "@/lib/money";
import { recordBillAction, supplierReceiptsAction, supplierReturnsAction } from "../actions";
import type { SupplierReceipt } from "../repo";

/** What was typed as money, or null while it isn't a figure yet. */
const money = (text: string) => {
  const r = zMoney.safeParse(normalizeNumberInput(text));
  return r.success ? r.data : null;
};
/** The posted figure; nothing when there is no price. */
const proposed = (r: SupplierReceipt) => (D(r.cost).isZero() ? "" : r.cost);

export function BillForm({
  credit = false,
  suppliers,
  today,
  initial,
}: {
  credit?: boolean;
  suppliers: { id: string; name: string }[];
  today: string;
  initial: { supplierId: string; receipts: SupplierReceipt[]; picked: string | null };
}) {
  const t = useTranslations("supplierBills");
  const w = useTranslations(credit ? "supplierBills.creditNote" : "supplierBills.bill");
  const tc = useTranslations("common");
  const router = useRouter();
  const save = useActionRunner();
  const load = useActionRunner();
  const [supplierId, setSupplierId] = useState(initial.supplierId);
  const [receipts, setReceipts] = useState(initial.receipts);
  // receipt id → the amount typed for it; a receipt that is not ticked has none
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const r = initial.receipts.find((x) => x.id === initial.picked);
    return r ? { [r.id]: proposed(r) } : {};
  });
  const [f, setF] = useState({ number: "", date: today, total: "", note: "" });
  const [scan, setScan] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [cmid] = useState(() => crypto.randomUUID());

  const chooseSupplier = (id: string) => {
    setSupplierId(id);
    setReceipts([]);
    setAmounts({});
    if (id) load.run(() => (credit ? supplierReturnsAction : supplierReceiptsAction)({ supplierId: id }), setReceipts);
  };

  const picked = receipts.filter((r) => r.id in amounts);
  const lines = picked.map((r) => ({ movementId: r.id, amount: money(amounts[r.id]!) }));
  const total = money(f.total);
  const distributed = sum(lines.map((l) => l.amount ?? "0"));
  const remaining = total === null ? null : moneyDiff(total, distributed);
  const over = remaining?.isNegative() ?? false;
  const incomplete = lines.some((l) => l.amount === null);

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.run(
          () =>
            recordBillAction({
              supplierId,
              credit,
              number: f.number || null,
              date: f.date,
              total: normalizeNumberInput(f.total),
              note: f.note || null,
              assetId: scan[0]?.id ?? null,
              clientMutationId: cmid,
              lines: lines.map((l) => ({ ...l, amount: l.amount ?? "" })),
            }),
          (r) => {
            toast.success(w("recordedToast"));
            router.push(`/finance/bills/${r.billId}`);
          },
          { inline: true },
        );
      }}
    >
      <Card className="grid gap-4 sm:grid-cols-2">
        <Field id="bill-supplier" label={t("supplier")} className="sm:col-span-2">
          <NativeSelect id="bill-supplier" required value={supplierId} onChange={(e) => chooseSupplier(e.target.value)}>
            <option value="">{t("chooseSupplier")}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="bill-number" label={w("numberOptional")}>
          <Input
            id="bill-number"
            maxLength={60}
            value={f.number}
            onChange={(e) => setF({ ...f, number: e.target.value })}
          />
        </Field>
        <Field id="bill-date" label={w("date")}>
          <DateInput
            id="bill-date"
            required
            max={today}
            value={f.date}
            onValueChange={(date) => setF({ ...f, date })}
          />
        </Field>
        <Field id="bill-total" label={w("totalPrinted")}>
          <Input
            id="bill-total"
            inputMode="decimal"
            dir="ltr"
            required
            value={f.total}
            onChange={(e) => setF({ ...f, total: e.target.value })}
          />
        </Field>
        <FileUpload
          label={w("scanOptional")}
          kind="RECEIPT"
          documents
          value={scan}
          onChange={setScan}
          onBusy={setUploading}
        />
        <Field id="bill-note" label={t("note")} className="sm:col-span-2">
          <Textarea
            id="bill-note"
            maxLength={1000}
            value={f.note}
            onChange={(e) => setF({ ...f, note: e.target.value })}
          />
        </Field>
      </Card>

      <Card className="space-y-3">
        <div>
          <h2 className="font-medium text-ink-900">{w("linesTitle")}</h2>
          <p className="text-sm text-ink-500">{w("linesHint")}</p>
        </div>
        <InlineError error={load.error} />
        {!supplierId ? (
          <p className="text-sm text-ink-500">{t("chooseSupplierFirst")}</p>
        ) : load.pending ? (
          <p className="text-sm text-ink-500" role="status">
            {tc("loading")}
          </p>
        ) : receipts.length === 0 ? (
          <p className="text-sm text-ink-500">{w("noReceipts")}</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {receipts.map((r) => {
              const on = r.id in amounts;
              const back = r.takenBack.reduce((q, p) => addQty(q, p.qty), D("0"));
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <label className="flex min-h-11 min-w-0 flex-1 basis-64 cursor-pointer items-center gap-3">
                    <Checkbox
                      checked={on}
                      onChange={(e) =>
                        setAmounts((a) => {
                          if (e.target.checked) return { ...a, [r.id]: proposed(r) };
                          const { [r.id]: _gone, ...rest } = a;
                          return rest;
                        })
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-ink-900">
                        {r.material} · <QtyText value={r.qty} unit={r.unit} />
                      </span>
                      <span className="block text-xs text-ink-500">
                        {r.site.name} · <DateText value={r.date} /> · {w("postedCost")}: <MoneyText value={r.cost} />
                      </span>
                      {back.gt(0) ? (
                        <span className="block text-xs text-warning-700">
                          {t("tookBack", { qty: formatQty(back), unit: r.baseUnit })}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  {on ? (
                    <Field id={`amount-${r.id}`} label={w("amount")} className="w-full sm:w-44">
                      <Input
                        id={`amount-${r.id}`}
                        inputMode="decimal"
                        dir="ltr"
                        required
                        value={amounts[r.id]}
                        onChange={(e) => setAmounts({ ...amounts, [r.id]: e.target.value })}
                      />
                    </Field>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="space-y-3">
        <dl className="grid grid-cols-2 gap-2 text-sm" aria-live="polite">
          <dt className="text-ink-500">{w("distributed")}</dt>
          <dd className="text-end">
            <MoneyText value={distributed} />
          </dd>
          <dt className="text-ink-500">{w("remaining")}</dt>
          <dd className="text-end font-medium text-ink-900">
            {remaining === null ? "—" : <MoneyText value={remaining} />}
          </dd>
        </dl>
        <InlineError error={over ? w("overTotal") : save.error} />
        <div className="flex justify-end gap-2">
          <Button asChild variant="ghost">
            <Link href="/finance/bills">{tc("cancel")}</Link>
          </Button>
          <Button type="submit" loading={save.pending} disabled={over || incomplete || uploading}>
            {w("save")}
          </Button>
        </div>
      </Card>
    </form>
  );
}
