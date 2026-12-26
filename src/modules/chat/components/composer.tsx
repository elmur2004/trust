"use client";
/**
 * Writing a message: up to five photos or documents (from the phone's files or its camera), "@" to mention someone
 * of the chat, and one client mutation id per content so a retry never sends it twice (`attempt.ts`). A file that did
 * not upload stays with its file and a retry; the camera and files are off without a connection.
 */
import { AtSign, Camera, Paperclip, Send, WifiOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { ActionResult } from "@/lib/actions/define-action";
import { useErrorText } from "@/lib/actions/use-action";
import { normalizeArabic } from "@/lib/arabic";
import { DOCUMENT_ACCEPT, IMAGE_ACCEPT, uploadMedia } from "@/lib/upload";
import { applyMention, mentionedIds, mentionQuery, type Named } from "../mentions";
import { nextAttempt, type Attempt } from "./attempt";
import { DraftChip, type Draft } from "./draft-chip";

const MAX_FILES = 5;

const onlineStore = {
  subscribe: (cb: () => void) => {
    window.addEventListener("online", cb);
    window.addEventListener("offline", cb);
    return () => {
      window.removeEventListener("online", cb);
      window.removeEventListener("offline", cb);
    };
  },
  get: () => navigator.onLine,
  server: () => true,
};

export interface Outgoing {
  body: string | null;
  attachmentIds: string[];
  mentionUserIds: string[];
  clientMutationId: string;
  /** Earlier ids of this draft whose answer never came. */
  retryOf: string[];
}

export function Composer({
  projectId,
  canAttach,
  members,
  onSend,
}: {
  projectId: string;
  canAttach: boolean;
  members: (Named & { role: string })[];
  /** True when the server took the message. */
  onSend: (m: Outgoing) => Promise<boolean>;
}) {
  const t = useTranslations("chat");
  const tr = useTranslations("roles");
  const errorText = useErrorText();
  const online = useSyncExternalStore(onlineStore.subscribe, onlineStore.get, onlineStore.server);
  const [body, setBody] = useState("");
  const [caret, setCaret] = useState(0);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [picked, setPicked] = useState<Named[]>([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const shot = useRef<HTMLInputElement>(null);
  const tried = useRef<Attempt[]>([]);
  const offlineId = useId();
  const count = useRef(0);
  useEffect(() => {
    count.current = drafts.length;
  }, [drafts]);
  // an emptied composer is a new message: nothing typed later is compared with what was tried before
  useEffect(() => {
    if (!body && drafts.length === 0) tried.current = [];
  }, [body, drafts]);

  const at = mentionQuery(body, caret);
  const q = at ? normalizeArabic(at.q) : "";
  const options =
    at && at.start !== dismissed ? members.filter((p) => normalizeArabic(p.name).includes(q)).slice(0, 6) : [];
  const current = Math.min(active, Math.max(0, options.length - 1));

  const pick = (p: Named) => {
    const next = applyMention(body, caret, p.name);
    setBody(next.text);
    setCaret(next.caret);
    setPicked((xs) => [...xs.filter((x) => x.id !== p.id), p]);
    setDismissed(at?.start ?? null);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const openMentions = () => {
    const el = area.current;
    const pos = el?.selectionStart ?? body.length;
    const pad = pos > 0 && !/\s/.test(body[pos - 1]!) ? " " : "";
    const text = `${body.slice(0, pos)}${pad}@${body.slice(pos)}`;
    const nextCaret = pos + pad.length + 1;
    setBody(text);
    setCaret(nextCaret);
    setDismissed(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const upload = async (d: Draft) => {
    const mark = (patch: Partial<Draft>) =>
      setDrafts((xs) => xs.map((x) => (x.key === d.key ? { ...x, ...patch } : x)));
    mark({ failed: false });
    const r = await uploadMedia(d.file, {
      kind: d.preview ? "PHOTO" : "DOCUMENT",
      target: { projectId },
      clientMutationId: d.key,
      fromLibrary: d.fromLibrary,
    });
    if (r.ok) return mark({ mediaId: r.data.mediaId });
    toast.error(errorText(r as Extract<ActionResult<unknown>, { ok: false }>));
    mark({ failed: true });
  };

  const add = (list: FileList | null, fromLibrary: boolean) => {
    const chosen = [...(list ?? [])];
    const room = MAX_FILES - count.current;
    if (chosen.length > room) toast.error(t("maxFiles", { n: MAX_FILES }));
    count.current += Math.min(room, chosen.length);
    for (const file of chosen.slice(0, Math.max(0, room))) {
      const image = /^image\/(jpeg|png|webp)$/.test(file.type);
      const preview = image ? URL.createObjectURL(file) : null;
      const key = crypto.randomUUID();
      const d: Draft = { key, name: file.name, file, fromLibrary, mediaId: null, failed: false, preview };
      setDrafts((xs) => [...xs, d]);
      void upload(d);
    }
  };

  const drop = (d: Draft) => {
    if (d.preview) URL.revokeObjectURL(d.preview);
    setDrafts((xs) => xs.filter((x) => x.key !== d.key));
  };

  const failed = drafts.some((d) => d.failed);
  const uploading = drafts.some((d) => !d.mediaId && !d.failed);
  const send = async () => {
    const text = body.trim();
    if ((!text && !drafts.length) || busy || uploading || failed || !online) return;
    setBusy(true);
    const content = {
      body: text || null,
      attachmentIds: drafts.map((d) => d.mediaId!),
      mentionUserIds: mentionedIds(text, picked),
    };
    const attempt = nextAttempt(tried.current, content, () => crypto.randomUUID());
    tried.current = attempt.tried;
    const ok = await onSend({ ...content, clientMutationId: attempt.clientMutationId, retryOf: attempt.retryOf });
    setBusy(false);
    if (!ok) return;
    tried.current = [];
    for (const d of drafts) if (d.preview) URL.revokeObjectURL(d.preview);
    setBody("");
    setCaret(0);
    setDrafts([]);
    setPicked([]);
    setDismissed(null);
    area.current?.focus();
  };

  const round =
    "grid size-12 shrink-0 place-items-center rounded-full border border-ink-200 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 disabled:opacity-50";

  return (
    <div>
      {drafts.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {drafts.map((d) => (
            <DraftChip key={d.key} draft={d} online={online} onRetry={() => void upload(d)} onRemove={() => drop(d)} />
          ))}
        </ul>
      ) : null}
      {!online ? (
        <p id={offlineId} className="mt-2 flex items-center gap-2 text-sm text-warning-700" role="status">
          <WifiOff aria-hidden className="size-4" />
          {t("offline")}
        </p>
      ) : null}
      {failed ? (
        <p className="mt-2 text-sm text-danger-600" role="alert">
          {t("failedFiles")}
        </p>
      ) : null}
      {options.length ? (
        <ul aria-label={t("mentionList")} className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-ink-200">
          {options.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                aria-current={i === current ? "true" : undefined}
                className="flex min-h-11 w-full items-center gap-2 px-3 text-start text-sm text-ink-900 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500 aria-[current=true]:bg-ink-100"
                onClick={() => pick(p)}
              >
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="text-xs text-ink-500">{tr(p.role)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Textarea
          ref={area}
          aria-label={t("placeholder")}
          placeholder={t("placeholder")}
          rows={1}
          maxLength={4000}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            setCaret(e.target.selectionStart);
            if (!e.target.value.includes("@")) setDismissed(null);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (options.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                return setActive((current + step + options.length) % options.length);
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                return pick(options[current]!);
              }
              if (e.key === "Escape") return setDismissed(at!.start);
            }
            // Enter sends on a keyboard; on a phone it is a new line (the send button sends)
            if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
              e.preventDefault();
              void send();
            }
          }}
          className="min-h-12 w-full"
        />
        <div className="flex items-center gap-2">
          {canAttach ? (
            <>
              <button
                type="button"
                className={round}
                aria-label={t("attach")}
                disabled={!online}
                aria-describedby={online ? undefined : offlineId}
                onClick={() => files.current?.click()}
              >
                <Paperclip aria-hidden className="size-5" />
              </button>
              <button
                type="button"
                className={`${round} hidden pointer-coarse:grid`}
                aria-label={t("camera")}
                disabled={!online}
                aria-describedby={online ? undefined : offlineId}
                onClick={() => shot.current?.click()}
              >
                <Camera aria-hidden className="size-5" />
              </button>
              <input
                ref={files}
                type="file"
                hidden
                multiple
                aria-label={t("attach")}
                accept={`${IMAGE_ACCEPT},${DOCUMENT_ACCEPT}`}
                onChange={(e) => {
                  add(e.target.files, true);
                  e.target.value = "";
                }}
              />
              <input
                ref={shot}
                type="file"
                hidden
                aria-label={t("camera")}
                accept={IMAGE_ACCEPT}
                capture="environment"
                onChange={(e) => {
                  add(e.target.files, false);
                  e.target.value = "";
                }}
              />
            </>
          ) : null}
          {members.length ? (
            <button type="button" className={round} aria-label={t("mention")} onClick={openMentions}>
              <AtSign aria-hidden className="size-5" />
            </button>
          ) : null}
          <Button
            type="submit"
            size="lg"
            className="ms-auto h-12"
            loading={busy}
            disabled={!online || uploading || failed}
            aria-label={t("send")}
          >
            <Send aria-hidden className="rtl:-scale-x-100" />
          </Button>
        </div>
      </form>
    </div>
  );
}
