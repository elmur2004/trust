"use client";
/**
 * Field "العهدة": balance, pending spends, history; a new spend works offline (the receipt photo is its own outbox
 * item, sent before the spend that references it).
 */
import { CloudUpload, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { CameraCapture, type CapturedPhoto } from "@/field/camera";
import { api } from "@/field/device";
import type { OutboxItem } from "@/field/outbox/db";
import { enqueue, flush, watchOutbox } from "@/field/outbox/outbox";
import { queuePhoto } from "@/field/photos";
import { normalizeNumberInput } from "@/lib/digits";
import type { CustodyTxDTO } from "../repo";
import { TxLine } from "./staff-custody";

type Mine = {
  balance: string;
  pending: CustodyTxDTO[];
  history: CustodyTxDTO[];
  projects: { id: string; name: string; code: string }[];
};

export function FieldCustody({ categories }: { categories: string[] }) {
  const t = useTranslations("custody");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const [d, setD] = useState<Mine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [queued, setQueued] = useState<OutboxItem[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);

  // spends still in the outbox stay visible ("قيد الإرسال"); when one leaves it, the list reloads
  useEffect(
    () =>
      watchOutbox((items) => {
        const mine = items.filter((i) => i.url === "/api/v1/field/custody");
        setQueued((prev) => {
          if (mine.length < prev.length) setTick((n) => n + 1);
          return mine;
        });
      }),
    [],
  );

  useEffect(() => {
    let live = true;
    void api<Mine>("/api/v1/field/custody").then((r) => {
      if (!live) return;
      if (r.ok) {
        setD(r.data);
        setError(null);
      } else setError(r.code === "OFFLINE" ? te("OFFLINE") : te.has(r.code) ? te(r.code) : te("INTERNAL"));
    });
    return () => {
      live = false;
    };
  }, [te, tick]);

  if (error && !d)
    return (
      <Card className="space-y-3">
        <InlineError error={error} />
        <Button variant="secondary" className="min-h-12 w-full" onClick={() => setTick((n) => n + 1)}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
      </Card>
    );
  if (!d) return <Skeleton className="h-40 w-full rounded-3xl" />;

  return (
    <div className="space-y-4">
      <Card className="bg-ink-950 text-cream">
        <p className="text-sm text-gold-200">{t("balance")}</p>
        <p className="font-display text-3xl">
          <MoneyText value={d.balance} />
        </p>
        <Button
          size="lg"
          variant="gold"
          className="mt-3 h-14 w-full text-base"
          onClick={() => setOpen(true)}
          disabled={d.projects.length === 0}
        >
          <Plus aria-hidden />
          {t("newSpend")}
        </Button>
      </Card>
      <Card className="space-y-2">
        <h2 className="font-display text-lg text-ink-900">{t("pending")}</h2>
        {d.pending.length === 0 && queued.length === 0 ? (
          <p className="text-sm text-ink-500">{t("noPending")}</p>
        ) : null}
        <ul className="divide-y divide-ink-100">
          {queued.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center gap-3 py-3">
              <CloudUpload aria-hidden className="size-5 text-ink-500" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-900">
                  {t("types.SPEND")}
                  {q.body.category ? ` · ${String(q.body.category)}` : ""}
                </p>
                {q.body.note ? <p className="text-xs text-ink-500">{String(q.body.note)}</p> : null}
              </div>
              <MoneyText value={String(q.body.amount ?? "0")} />
              <StatusChip tone={q.status === "failed" ? "danger" : "neutral"}>
                {q.status === "failed" ? t("queuedFailed") : t("queuedChip")}
              </StatusChip>
            </li>
          ))}
          {d.pending.map((tx) => (
            <li key={tx.id} className="py-3">
              <TxLine tx={tx}>
                {confirming === tx.id ? (
                  <div
                    className="flex w-full flex-wrap items-center gap-2"
                    role="group"
                    aria-label={t("confirmCancel")}
                  >
                    <span className="text-sm text-ink-700">{t("confirmCancel")}</span>
                    <Button
                      size="sm"
                      variant="danger"
                      className="min-h-11"
                      onClick={async () => {
                        setConfirming(null);
                        const r = await api(`/api/v1/field/custody/${tx.id}/cancel`, { method: "POST" });
                        if (r.ok) toast.success(t("cancelled"));
                        else toast.error(te.has(r.code) ? te(r.code) : te("INTERNAL"));
                        setTick((n) => n + 1);
                      }}
                    >
                      {t("confirmCancelYes")}
                    </Button>
                    <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirming(null)}>
                      {tc("cancel")}
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirming(tx.id)}>
                    {t("cancelSpend")}
                  </Button>
                )}
              </TxLine>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="space-y-2">
        <h2 className="font-display text-lg text-ink-900">{t("history")}</h2>
        {d.history.length === 0 ? <p className="text-sm text-ink-500">{t("fieldEmpty")}</p> : null}
        <ul className="divide-y divide-ink-100">
          {d.history.map((tx) => (
            <li key={tx.id} className="py-3">
              <TxLine tx={tx} />
            </li>
          ))}
        </ul>
      </Card>
      <SpendSheet
        open={open}
        onClose={() => setOpen(false)}
        projects={d.projects}
        categories={categories}
        onDone={() => (setOpen(false), setTick((n) => n + 1))}
      />
    </div>
  );
}

function SpendSheet({
  open,
  onClose,
  projects,
  categories,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  projects: Mine["projects"];
  categories: string[];
  onDone: () => void;
}) {
  const t = useTranslations("custody");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(categories[0] ?? "");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [camera, setCamera] = useState(false);
  const [noReceipt, setNoReceipt] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const project = projects.find((p) => p.id === projectId);
  const reset = () => (
    setAmount(""),
    setNote(""),
    setPhoto(null),
    setCamera(false),
    setNoReceipt(false),
    setReason(""),
    setError(null)
  );

  const submit = async () => {
    setError(null);
    const value = normalizeNumberInput(amount);
    if (!value || Number(value) <= 0) return setError(te("VALIDATION"));
    if (!photo && !(noReceipt && reason.trim().length >= 3)) return setError(te("RECEIPT_REQUIRED"));
    setBusy(true);
    const label = `${t("newSpend")} — ${project?.name ?? ""}`;
    const photoMutationId = photo ? await queuePhoto(projectId, photo, label, "RECEIPT") : null;
    await enqueue({
      url: "/api/v1/field/custody",
      body: {
        projectId,
        amount: value,
        category,
        note: note.trim() || null,
        photoMutationId,
        noReceiptReason: photo ? null : reason.trim(),
        occurredAt: new Date().toISOString(),
        clientMutationId: crypto.randomUUID(),
      },
      label,
    });
    const sent = await flush();
    setBusy(false);
    toast.success(navigator.onLine === false || sent === 0 ? t("queued") : t("sent"));
    reset();
    onDone();
  };

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? null : (reset(), onClose()))}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{t("newSpend")}</SheetTitle>
          <SheetDescription>{t("receipt")}</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-4">
          <Field id="sp-amount" label={t("amount")}>
            <Input
              id="sp-amount"
              inputMode="decimal"
              dir="ltr"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-12 text-lg"
            />
          </Field>
          <Field id="sp-cat" label={t("category")}>
            <NativeSelect id="sp-cat" value={category} onChange={(e) => setCategory(e.target.value)} className="h-12">
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {projects.length > 1 ? (
            <Field id="sp-proj" label={t("project")}>
              <NativeSelect
                id="sp-proj"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="h-12"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <Field id="sp-note" label={t("note")}>
            <Textarea id="sp-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {photo ? (
            <div className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
              <img src={photo.url} alt={t("photo")} className="max-h-48 rounded-2xl" />
              <Button
                type="button"
                variant="secondary"
                className="min-h-12 w-full"
                onClick={() => (setPhoto(null), setCamera(true))}
              >
                {t("retake")}
              </Button>
              <Button type="button" variant="ghost" className="min-h-12 w-full" onClick={() => setPhoto(null)}>
                <Trash2 aria-hidden />
                {tc("remove")}
              </Button>
            </div>
          ) : camera ? (
            <CameraCapture
              facing="environment"
              stamp={project?.code ?? ""}
              label={t("takeReceipt")}
              onCapture={(p) => (setPhoto(p), setCamera(false))}
            />
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="h-12 w-full"
                onClick={() => setCamera(true)}
              >
                {t("takeReceipt")}
              </Button>
              <label className="flex min-h-12 items-center gap-3">
                <Checkbox checked={noReceipt} onChange={(e) => setNoReceipt(e.target.checked)} />
                <span>{t("noReceipt")}</span>
              </label>
              {noReceipt ? (
                <Field id="sp-reason" label={t("noReceiptReason")}>
                  <Input id="sp-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
              ) : null}
            </>
          )}
          <InlineError error={error} />
        </SheetBody>
        <SheetFooter>
          <Button size="lg" className="h-14 w-full text-base" loading={busy} onClick={submit}>
            {t("send")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
