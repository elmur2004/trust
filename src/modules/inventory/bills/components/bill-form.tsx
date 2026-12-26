"use client";
/**
 * "فاتورة مورد جديدة": the paper (supplier, number, date, total, scan) and the supplier's receipts it charges for.
 * The server is the judge; what is left of the bill is shown while typing and may never go below zero.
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
import { D, formatQty, moneyDiff, sum, zMoney } from "@/lib/money";
import { recordBillAction, supplierReceiptsAction } from "../actions";
import { takenBackBy } from "../../valuation";
import type { SupplierReceipt } from "../repo";

/** What was typed as money, or null while it isn't a figure yet. */
const money = (text: string) => {
  const r = zMoney.safeParse(normalizeNumberInput(text));
  return r.success ? r.data : null;
};
/** What the supplier had taken back of a receipt by the bill's day. */
const wentBack = (r: SupplierReceipt, day: string) =>
  takenBackBy(
    r.takenBack.map((p) => ({ day: p.day, qty: D(p.qty), cost: D(p.cost) })),
    day,
  );
/** What the receipt still costs the site on that day; nothing when it has no price or went back whole. */
const proposed = (r: SupplierReceipt, day: string) => {
  const net = moneyDiff(r.cost, wentBack(r, day).cost);
  return D(r.cost).isZero() || !net.gt(0) ? "" : net.toFixed(2);
};

export function BillForm({
  suppliers,
  today,
  initial,
}: {
  suppliers: { id: string; name: string }[];
  today: string;
  initial: { supplierId: string; receipts: SupplierReceipt[]; picked: string | null };
}) {
  const t = useTranslations("supplierBills");
  const tc = useTranslations("common");
  const router = useRouter();
  const save = useActionRunner();
  const load = useActionRunner();
  const [supplierId, setSupplierId] = useState(initial.supplierId);
  const [receipts, setReceipts] = useState(initial.receipts);
  // receipt id → the amount typed for it; a receipt that is not ticked has none
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const r = initial.receipts.find((x) => x.id === initial.picked);
    return r ? { [r.id]: proposed(r, today) } : {};
  });
  const [f, setF] = useState({ number: "", date: today, total: "", note: "" });
  const [scan, setScan] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [cmid] = useState(() => crypto.randomUUID());

  const chooseSupplier = (id: string) => {
    setSupplierId(id);
    setReceipts([]);
    setAmounts({});
    if (id) load.run(() => supplierReceiptsAction({ supplierId: id }), setReceipts);
  };

  // a proposal nobody changed follows the bill's day: a return after that day is not on the paper
  const chooseDate = (date: string) => {
    setAmounts((a) => {
      const next = { ...a };
      for (const r of receipts) if (r.id in a && a[r.id] === proposed(r, f.date)) next[r.id] = proposed(r, date);
      return next;
    });
    setF({ ...f, date });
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
              number: f.number || null,
              date: f.date,
              total: normalizeNumberInput(f.total),
              note: f.note || null,
              assetId: scan[0]?.id ?? null,
              clientMutationId: cmid,
              lines: picked.map((r) => ({
                movementId: r.id,
                amount: money(amounts[r.id]!) ?? "",
                returnedSeen: wentBack(r, f.date).qty.toFixed(3),
              })),
            }),
          (r) => {
            toast.success(t("recordedToast"));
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
        <Field id="bill-number" label={t("numberOptional")}>
          <Input
            id="bill-number"
            maxLength={60}
            value={f.number}
            onChange={(e) => setF({ ...f, number: e.target.value })}
          />
        </Field>
        <Field id="bill-date" label={t("date")}>
          <DateInput id="bill-date" required max={today} value={f.date} onValueChange={chooseDate} />
        </Field>
        <Field id="bill-total" label={t("totalPrinted")}>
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
          label={t("scanOptional")}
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
          <h2 className="font-medium text-ink-900">{t("linesTitle")}</h2>
          <p className="text-sm text-ink-500">{t("linesHint")}</p>
        </div>
        <InlineError error={load.error} />
        {!supplierId ? (
          <p className="text-sm text-ink-500">{t("chooseSupplierFirst")}</p>
        ) : load.pending ? (
          <p className="text-sm text-ink-500" role="status">
            {tc("loading")}
          </p>
        ) : receipts.length === 0 ? (
          <p className="text-sm text-ink-500">{t("noReceipts")}</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {receipts.map((r) => {
              const on = r.id in amounts;
              const back = wentBack(r, f.date).qty;
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <label className="flex min-h-11 min-w-0 flex-1 basis-64 cursor-pointer items-center gap-3">
                    <Checkbox
                      checked={on}
                      onChange={(e) =>
                        setAmounts((a) => {
                          if (e.target.checked) return { ...a, [r.id]: proposed(r, f.date) };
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
                        {r.site.name} · <DateText value={r.date} /> · {t("postedCost")}: <MoneyText value={r.cost} />
                      </span>
                      {back.gt(0) ? (
                        <span className="block text-xs text-warning-700">
                          {t("tookBack", { qty: formatQty(back), unit: r.baseUnit })}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  {on ? (
                    <Field id={`amount-${r.id}`} label={t("amount")} className="w-full sm:w-44">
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
          <dt className="text-ink-500">{t("distributed")}</dt>
          <dd className="text-end">
            <MoneyText value={distributed} />
          </dd>
          <dt className="text-ink-500">{t("remaining")}</dt>
          <dd className="text-end font-medium text-ink-900">
            {remaining === null ? "—" : <MoneyText value={remaining} />}
          </dd>
        </dl>
        <InlineError error={over ? t("overTotal") : save.error} />
        <div className="flex justify-end gap-2">
          <Button asChild variant="ghost">
            <Link href="/finance/bills">{tc("cancel")}</Link>
          </Button>
          <Button type="submit" loading={save.pending} disabled={over || incomplete || uploading}>
            {t("save")}
          </Button>
        </div>
      </Card>
    </form>
  );
}
