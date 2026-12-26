"use client";
/** One message: who and when, its text (mentions highlighted), card or files, "شافها", edit and delete. */
import { ChevronLeft, FileText, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { DateText } from "@/components/trust/date-text";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import type { Role } from "@/lib/auth/permissions";
import { formatEGP } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PortalAttachmentDTO, PortalCardDTO, PortalMessageDTO } from "@/modules/portal/dto.portal";
import { cardHref } from "../cards";
import { splitMentions } from "../mentions";
import { canDelete, canEdit } from "../rules";

export type Msg = PortalMessageDTO & { authorRole?: string | null };

export function useFileSize() {
  const t = useTranslations("chat");
  return (bytes: number) =>
    bytes < 1024 * 1024
      ? t("kb", { n: String(Math.max(1, Math.round(bytes / 1024))) })
      : t("mb", { n: (bytes / 1024 / 1024).toFixed(1) });
}

function Attachments({ files, mine }: { files: PortalAttachmentDTO[]; mine: boolean }) {
  const t = useTranslations("chat");
  const size = useFileSize();
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((a) =>
        a.image ? (
          <a
            key={a.id}
            href={`/api/media/${a.id}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl focus-visible:outline-2 focus-visible:outline-gold-500"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
            <img
              src={`/api/media/${a.id}?thumb=1`}
              alt={t("attachment")}
              className="size-24 rounded-xl object-cover"
              loading="lazy"
            />
          </a>
        ) : (
          <a
            key={a.id}
            href={`/api/media/${a.id}`}
            download={a.name ?? true}
            className={cn(
              "flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-gold-500",
              mine ? "border-ink-500 text-cream" : "border-ink-200 bg-surface text-ink-900",
            )}
          >
            <FileText aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0">
              <bdi className="block truncate">{a.name ?? t("fileMessage")}</bdi>
              {a.size ? <span className="block text-xs opacity-70">{size(a.size)}</span> : null}
            </span>
          </a>
        ),
      )}
    </div>
  );
}

/** Both panels sit on a light surface, so their buttons read the same on your own dark bubble. */
const PANEL = "mt-1 space-y-2 rounded-xl bg-surface p-2 text-ink-900";

export function EditPanel({
  value,
  busy,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  busy: boolean;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("chat");
  return (
    <div className={PANEL}>
      <Textarea aria-label={t("edit")} rows={2} autoFocus value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="flex gap-2">
        <Button className="min-h-11" loading={busy} disabled={!value.trim()} onClick={onSave}>
          {t("save")}
        </Button>
        <Button className="min-h-11" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}

export function DeletePanel({
  mine,
  reason,
  busy,
  onReason,
  onDelete,
  onCancel,
}: {
  /** Removing somebody else's message needs a reason. */
  mine: boolean;
  reason: string;
  busy: boolean;
  onReason: (v: string) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("chat");
  return (
    <div className={PANEL} role="group" aria-label={t("confirmDelete")}>
      <p className="text-sm">{t("confirmDelete")}</p>
      {!mine ? (
        <label className="block text-sm">
          {t("deleteReason")}
          <Input
            autoFocus
            maxLength={300}
            value={reason}
            onChange={(e) => onReason(e.target.value)}
            className="mt-1 min-h-11"
          />
        </label>
      ) : null}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="danger"
          className="min-h-11"
          loading={busy}
          disabled={!mine && reason.trim().length < 3}
          onClick={onDelete}
        >
          {t("delete")}
        </Button>
        <Button size="sm" variant="ghost" className="min-h-11" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}

export function MessageBubble({
  m,
  role,
  projectId,
  names,
  seenBy,
  now,
  windowMs,
  moderator,
  onEdit,
  onDelete,
}: {
  m: Msg;
  role: Role;
  projectId: string;
  /** Who can be mentioned here (for highlighting). */
  names: string[];
  /** Null: nobody yet. A list: who read it (empty for a client, who only learns that it was seen). */
  seenBy: string[] | null;
  now: number;
  windowMs: number;
  moderator: boolean;
  /** Both answer true when the server accepted. */
  onEdit: (id: string, body: string) => Promise<boolean>;
  onDelete: (id: string, reason: string | null) => Promise<boolean>;
}) {
  const t = useTranslations("chat");
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const editable = canEdit(m, now, windowMs);
  const deletable = canDelete(m, now, windowMs, moderator);
  const solid = m.mine && !m.card;

  // numbers and amounts are isolated so the currency and digits never flip inside Arabic text
  const ltr = (chunks: React.ReactNode) => <bdi dir="ltr">{chunks}</bdi>;
  const cardText = (c: PortalCardDTO) => {
    switch (c.type) {
      case "photos_published":
        return (
          <>
            {t.rich("cards.photos_published", { count: c.count, n: ltr })}
            {c.caption ? ` — ${c.caption}` : ""}
          </>
        );
      case "invoice_request":
        return t.rich("cards.invoice_request", {
          number: c.invoiceNumber ?? "",
          amount: c.amount ? formatEGP(c.amount) : "",
          n: ltr,
          m: ltr,
        });
      case "payment_received":
        return t.rich("cards.payment_received", { amount: c.amount ? formatEGP(c.amount) : "", m: ltr });
      case "change_order":
        return t.rich("cards.change_order", { code: c.code ?? "", n: ltr });
    }
  };
  const href = m.card ? cardHref(role, projectId, m.card.type) : null;
  const run = async (fn: () => Promise<boolean>, done: () => void) => {
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    if (ok) done();
  };
  const iconButton =
    "grid size-11 place-items-center rounded-full opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-gold-500";

  return (
    <li className={cn("flex", m.mine ? "justify-start" : "justify-end")}>
      <div
        className={cn(
          "max-w-[85%] min-w-0 rounded-2xl px-3 py-2",
          m.card ? "bg-gold-50 text-ink-900" : m.mine ? "bg-ink-950 text-cream" : "bg-surface-2 text-ink-900",
        )}
      >
        <p className={cn("text-xs", solid ? "text-gold-200" : "text-ink-500")}>
          {m.mine ? t("you") : (m.author ?? "")} · <DateText value={m.createdAt} time />
          {m.edited && !m.deleted ? ` · ${t("edited")}` : ""}
        </p>
        {m.deleted ? (
          <p className="text-sm italic opacity-70">{t("deleted")}</p>
        ) : editing !== null ? (
          <EditPanel
            value={editing}
            busy={busy}
            onChange={setEditing}
            onSave={() =>
              run(
                () => onEdit(m.id, editing),
                () => setEditing(null),
              )
            }
            onCancel={() => setEditing(null)}
          />
        ) : (
          <>
            {m.card ? (
              href ? (
                <Link
                  href={href}
                  className="flex min-h-11 items-center gap-2 rounded-xl font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-gold-500"
                >
                  <span>{cardText(m.card)}</span>
                  <ChevronLeft aria-hidden className="size-4 shrink-0 ltr:-scale-x-100" />
                </Link>
              ) : (
                <p className="font-medium">{cardText(m.card)}</p>
              )
            ) : null}
            {m.body && !m.card ? (
              <p className="break-words whitespace-pre-line">
                {splitMentions(m.body, names).map((part, i) =>
                  part.mention ? (
                    <mark
                      key={i}
                      className={cn(
                        "rounded bg-transparent font-medium",
                        solid ? "text-gold-200" : "text-gold-700 underline",
                      )}
                    >
                      {part.text}
                    </mark>
                  ) : (
                    part.text
                  ),
                )}
              </p>
            ) : null}
            {m.attachments.length ? <Attachments files={m.attachments} mine={solid} /> : null}
            {seenBy ? (
              <p className={cn("mt-1 text-xs", solid ? "text-gold-200" : "text-ink-500")}>
                {seenBy.length ? t("seenBy", { names: seenBy.join("، ") }) : t("seen")}
              </p>
            ) : null}
            {deleting ? (
              <DeletePanel
                mine={m.mine}
                reason={reason}
                busy={busy}
                onReason={setReason}
                onDelete={() =>
                  run(
                    () => onDelete(m.id, m.mine ? null : reason.trim()),
                    () => setDeleting(false),
                  )
                }
                onCancel={() => setDeleting(false)}
              />
            ) : editable || deletable ? (
              <div className="mt-1 flex gap-1">
                {editable ? (
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={t("edit")}
                    onClick={() => setEditing(m.body ?? "")}
                  >
                    <Pencil aria-hidden className="size-4" />
                  </button>
                ) : null}
                {deletable ? (
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={t("delete")}
                    onClick={() => setDeleting(true)}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}
