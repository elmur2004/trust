"use client";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { onScreen } from "@/modules/media/selection";
import { bulkAcceptAction, reviewReportAction } from "../actions";

export interface QueueRow {
  id: string;
  workDate: string;
  status: "SUBMITTED" | "INCOMPLETE" | "MISSING" | "ACCEPTED" | "REJECTED";
  flags: string[];
  needsLook: boolean;
  summary: string | null;
  project: { name: string; code: string };
  author: { name: string };
  taskCount: number;
  photos: number;
}

const TONE = {
  SUBMITTED: "info",
  INCOMPLETE: "warning",
  MISSING: "danger",
  ACCEPTED: "success",
  REJECTED: "danger",
} as const;

export function ReportStatus({ status }: { status: keyof typeof TONE }) {
  const t = useTranslations("reports.statuses");
  return <StatusChip tone={TONE[status]}>{t(status)}</StatusChip>;
}

export function FlagChips({ flags }: { flags: string[] }) {
  const t = useTranslations("reports.flags");
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <StatusChip key={f} tone="warning">
          {t.has(f) ? t(f) : f}
        </StatusChip>
      ))}
    </span>
  );
}

/** Nightly queue: rows needing a look first; clean ones can be selected and accepted together. */
export function ReviewQueue({ rows, canReview }: { rows: QueueRow[]; canReview: boolean }) {
  const t = useTranslations("reports");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  // one bulk accept takes at most 200
  const clean = rows
    .filter((r) => !r.needsLook)
    .map((r) => r.id)
    .slice(0, 200);
  const [picked, setPicked] = useState<string[]>([]);
  // a filter may hide rows that were picked: only what is on screen is counted and accepted
  const selected = onScreen(picked, clean);
  if (rows.length === 0) return <p className="p-6 text-center text-sm text-ink-500">{t("empty")}</p>;
  return (
    <div>
      {canReview && clean.length ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <Button size="sm" variant="ghost" onClick={() => setPicked(selected.length ? [] : clean)}>
            {t("selectClean")}
          </Button>
          <Button
            size="sm"
            disabled={selected.length === 0}
            loading={pending}
            onClick={() =>
              run(
                () => bulkAcceptAction({ reportIds: selected }),
                (r) => (toast.success(t("acceptedSummary", r)), setPicked([]), router.refresh()),
              )
            }
          >
            <Check aria-hidden />
            {t("bulkAccept", { n: selected.length })}
          </Button>
        </div>
      ) : null}
      <ul className="divide-y divide-ink-100">
        {rows.map((r) => (
          <li key={r.id} className={`flex items-start gap-2 p-3 md:gap-3 ${r.needsLook ? "bg-warning-50/40" : ""}`}>
            {canReview && !r.needsLook ? (
              <label className="grid size-11 shrink-0 cursor-pointer place-items-center">
                <Checkbox
                  aria-label={`${r.project.name} — ${r.author.name} — ${r.workDate}`}
                  checked={picked.includes(r.id)}
                  onChange={(e) => setPicked((xs) => (e.target.checked ? [...xs, r.id] : xs.filter((x) => x !== r.id)))}
                />
              </label>
            ) : (
              <span className="size-11 shrink-0 max-md:hidden" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <Link href={`/reports/${r.id}`} className="font-medium text-ink-900 hover:underline">
                {r.project.name} · {r.author.name}
              </Link>
              <p className="text-xs text-ink-500">
                <DateText value={r.workDate} /> · {r.taskCount} {t("columns.tasks")} · {r.photos} {t("columns.photos")}
                {r.summary ? ` · ${r.summary.slice(0, 80)}` : ""}
              </p>
              <span className="mt-2 flex flex-wrap gap-1 md:hidden">
                <ReportStatus status={r.status} />
                <FlagChips flags={r.flags} />
              </span>
            </div>
            <span className="flex max-w-[50%] flex-wrap justify-end gap-1 max-md:hidden">
              <FlagChips flags={r.flags} />
              <ReportStatus status={r.status} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Accept (optional client line) or reject (comment required); a MISSING report is accepted with an excuse. */
export function ReviewForm({ reportId, status }: { reportId: string; status: string }) {
  const t = useTranslations("reports.detail");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [comment, setComment] = useState("");
  const [clientNote, setClientNote] = useState("");
  const missing = status === "MISSING";
  const decide = (decision: "ACCEPT" | "REJECT") =>
    run(
      () => reviewReportAction({ reportId, decision, comment: comment || null, clientNote: clientNote || null }),
      () => (toast.success(t("decided")), router.refresh()),
      { inline: true },
    );
  return (
    <div className="space-y-4">
      <Field
        id="rv-comment"
        label={missing ? t("excuse") : t("comment")}
        hint={missing ? t("excuseHint") : t("commentHint")}
      >
        <Textarea
          id="rv-comment"
          rows={2}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Field>
      {!missing ? (
        <Field id="rv-client" label={t("clientNote")} hint={t("clientNoteHint")}>
          <Textarea
            id="rv-client"
            rows={2}
            maxLength={500}
            value={clientNote}
            onChange={(e) => setClientNote(e.target.value)}
          />
        </Field>
      ) : null}
      <InlineError error={error} />
      <div className="flex flex-wrap gap-2">
        <Button loading={pending} onClick={() => decide("ACCEPT")}>
          <Check aria-hidden />
          {missing ? t("excuse") : t("accept")}
        </Button>
        {!missing ? (
          <Button variant="quiet-danger" className="ms-auto" loading={pending} onClick={() => decide("REJECT")}>
            <X aria-hidden />
            {t("reject")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
