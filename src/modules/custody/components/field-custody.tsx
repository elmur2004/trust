"use client";
/**
 * Field "العهدة": balance, pending spends, history; a new spend works offline (the receipt photo is its own outbox
 * item, sent before the spend that references it). A pending spend can be corrected the same way.
 */
import { CloudUpload, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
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
import { useCachedRead } from "@/field/cache";
import { api } from "@/field/device";
import { KeptNotice, useRefusalText } from "@/field/kept-notice";
import type { OutboxItem } from "@/field/outbox/db";
import { watchOutbox } from "@/field/outbox/outbox";
import { keepPages } from "@/field/pages";
import { mediaStep } from "@/field/photos";
import { sendWrite } from "@/field/send";
import { normalizeNumberInput } from "@/lib/digits";
import { splitNote } from "../note";
import type { CustodyTxDTO } from "../repo";
import { TxLine } from "./staff-custody";

type Mine = {
  balance: string;
  pending: CustodyTxDTO[];
  history: CustodyTxDTO[];
  projects: { id: string; name: string; code: string }[];
};

export function FieldCustody({ userId, categories }: { userId: string; categories: string[] }) {
  const t = useTranslations("custody");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const refusal = useRefusalText();
  const [tick, setTick] = useState(0);
  const read = useCachedRead<Mine>(`custody:${userId}`, "/api/v1/field/custody", tick);
  const d = read.data;
  useEffect(() => void keepPages(["/field/custody"]), []);
  const [open, setOpen] = useState(false);
  const [queued, setQueued] = useState<OutboxItem[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<CustodyTxDTO | null>(null);

  // spends still in the outbox stay visible ("قيد الإرسال"); when one leaves it, the list reloads
  useEffect(
    () =>
      watchOutbox((items) => {
        const mine = items.filter((i) => i.url.startsWith("/api/v1/field/custody"));
        setQueued((prev) => {
          if (mine.length < prev.length) setTick((n) => n + 1);
          return mine;
        });
      }),
    [],
  );

  if (!d && !read.error) return <Skeleton className="h-40 w-full rounded-3xl" />;
  if (!d)
    return (
      <Card className="space-y-3">
        <InlineError error={read.error ? refusal(read.error) : null} />
        <Button variant="secondary" className="min-h-12 w-full" onClick={read.retry}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
      </Card>
    );

  // spent more than was advanced: the company owes the engineer
  const owed = d.balance.startsWith("-");
  const editQueued = (id: string) => queued.some((q) => q.url === `/api/v1/field/custody/${id}`);

  return (
    <div className="space-y-4">
      <KeptNotice read={read} />
      <Card className="bg-ink-950 text-cream">
        <p className="text-sm text-gold-200">{owed ? t("youAreOwed") : t("balance")}</p>
        <p className="font-display text-3xl">
          <MoneyText value={owed ? d.balance.slice(1) : d.balance} />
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
                  {q.method === "PUT" ? t("editTitle") : t("types.SPEND")}
                  {q.body.category ? ` · ${String(q.body.category)}` : ""}
                </p>
                {q.body.note ? <p className="text-xs text-ink-500">{String(q.body.note)}</p> : null}
              </div>
              <MoneyText value={String(q.body.amount ?? "0")} />
              <StatusChip tone={q.status === "failed" ? "danger" : "neutral"}>
                {q.status === "failed" ? t("queuedFailed") : q.method === "PUT" ? t("editQueued") : t("queuedChip")}
              </StatusChip>
            </li>
          ))}
          {d.pending.map((tx) => (
            <li key={tx.id} className="py-3">
              <TxLine tx={tx}>
                {editQueued(tx.id) ? null : confirming === tx.id ? (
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
                      disabled={read.savedAt !== null} // withdrawing needs the server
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
                  <div className="flex w-full flex-wrap gap-2">
                    {tx.type === "SPEND" && (d.projects.length || tx.project) ? (
                      <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setEditing(tx)}>
                        <Pencil aria-hidden />
                        {t("editSpend")}
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirming(tx.id)}>
                      {t("cancelSpend")}
                    </Button>
                  </div>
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
      {editing ? (
        <SpendSheet
          key={editing.id}
          open
          editing={editing}
          onClose={() => setEditing(null)}
          projects={d.projects}
          categories={categories}
          onDone={() => (setEditing(null), setTick((n) => n + 1))}
        />
      ) : null}
    </div>
  );
}

/** Exported for its tests. */
export function SpendSheet({
  open,
  onClose,
  projects,
  categories,
  onDone,
  editing,
}: {
  editing?: CustodyTxDTO;
  open: boolean;
  onClose: () => void;
  projects: Mine["projects"];
  categories: string[];
  onDone: () => void;
}) {
  const t = useTranslations("custody");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const refusal = useRefusalText();
  const was = splitNote(editing?.note ?? null);
  // a spend keeps its own site: it stays in the list, and chosen, even when the engineer is no longer on it
  const own = editing?.project;
  const leftSite = own && !projects.some((p) => p.id === own.id) ? { ...own, code: "" } : null;
  const sites = leftSite ? [leftSite, ...projects] : projects;
  const [projectId, setProjectId] = useState(own?.id ?? projects[0]?.id ?? "");
  // photos can only be added to a site one is on
  const offSite = leftSite?.id === projectId;
  const [amount, setAmount] = useState(editing?.amount ?? "");
  const [category, setCategory] = useState(editing?.category ?? categories[0] ?? "");
  const [note, setNote] = useState(was.note);
  const [keptPhoto, setKeptPhoto] = useState(editing?.photoId ?? null);
  // the shot keeps its id, so sending it again replaces it instead of adding a second copy
  const [photo, setPhoto] = useState<(CapturedPhoto & { id: string }) | null>(null);
  const [camera, setCamera] = useState(false);
  const [noReceipt, setNoReceipt] = useState(!!was.noReceiptReason);
  const [reason, setReason] = useState(was.noReceiptReason);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const project = sites.find((p) => p.id === projectId);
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
    if (photo && offSite) return setError(t("leftSitePhoto"));
    if (!photo && !keptPhoto && !(noReceipt && reason.trim().length >= 3)) return setError(te("RECEIPT_REQUIRED"));
    setBusy(true);
    const label = `${editing ? t("editTitle") : t("newSpend")} — ${project?.name ?? ""}`;
    const r = await sendWrite([
      ...(photo ? [mediaStep(projectId, photo.blob, label, "RECEIPT", photo.id, photo)] : []),
      {
        url: editing ? `/api/v1/field/custody/${editing.id}` : "/api/v1/field/custody",
        method: editing ? "PUT" : "POST",
        body: {
          projectId,
          amount: value,
          category,
          note: note.trim() || null,
          photoMutationId: photo?.id ?? null,
          noReceiptReason: photo || keptPhoto ? null : reason.trim(),
          keepPhoto: !photo && !!keptPhoto,
          occurredAt: new Date().toISOString(),
        },
        label,
      },
    ]);
    setBusy(false);
    // refused: the sheet stays with what was typed and shot
    if (r.state === "refused") return setError(refusal(r));
    toast.success(r.state === "queued" ? t("queued") : editing ? t("edited") : t("sent"));
    reset();
    onDone();
  };

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? null : (reset(), onClose()))}>
      <SheetContent closeLabel={tc("close")}>
        <SheetHeader>
          <SheetTitle>{editing ? t("editTitle") : t("newSpend")}</SheetTitle>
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
          {sites.length > 1 ? (
            <Field id="sp-proj" label={t("project")}>
              <NativeSelect
                id="sp-proj"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="h-12"
              >
                {sites.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === leftSite?.id ? `${p.name} (${t("leftSite")})` : p.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <Field id="sp-note" label={t("note")}>
            <Textarea id="sp-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {offSite ? <p className="text-sm text-warning-700">{t("leftSitePhoto")}</p> : null}
          {keptPhoto && !photo ? (
            <div className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
              <img src={`/api/media/${keptPhoto}?thumb=1`} alt={t("keptPhoto")} className="max-h-48 rounded-2xl" />
              <Button
                type="button"
                variant="secondary"
                className="min-h-12 w-full"
                disabled={offSite}
                onClick={() => (setKeptPhoto(null), setCamera(true))}
              >
                {t("retake")}
              </Button>
              <Button type="button" variant="ghost" className="min-h-12 w-full" onClick={() => setKeptPhoto(null)}>
                <Trash2 aria-hidden />
                {tc("remove")}
              </Button>
            </div>
          ) : photo ? (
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
          ) : camera && !offSite ? (
            <CameraCapture
              facing="environment"
              stamp={project?.code ?? ""}
              label={t("takeReceipt")}
              onCapture={(p) => (setPhoto({ ...p, id: crypto.randomUUID() }), setCamera(false))}
            />
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="h-12 w-full"
                disabled={offSite}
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
            {editing ? t("saveEdit") : t("send")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
