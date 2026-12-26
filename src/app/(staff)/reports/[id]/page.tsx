import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DateText } from "@/components/trust/date-text";
import { PageHeader } from "@/components/trust/page-header";
import { StatusChip } from "@/components/trust/status-chip";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatQty } from "@/lib/money";
import { FlagChips, ReportStatus, ReviewForm } from "@/modules/reports/components/review";
import { reportDetail } from "@/modules/reports/repo";
import { UrgentChip } from "@/modules/tasks/components/urgent-chip";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "report");

const time = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeStyle: "short", timeZone: "Africa/Cairo" });

function Thumbs({ ids, alt }: { ids: string[]; alt: string }) {
  if (!ids.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {ids.map((id) => (
        <li key={id}>
          <a href={`/api/media/${id}`} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
            <img
              src={`/api/media/${id}?thumb=1`}
              alt={alt}
              className="size-20 rounded-xl object-cover"
              loading="lazy"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("report.view", LIST);
  const { id } = await params;
  const r = await reportDetail(ctx, id);
  const t = await getTranslations("reports");
  const tt = await getTranslations("tasks");
  const td = await getTranslations("reports.detail");
  const open = ["SUBMITTED", "INCOMPLETE", "MISSING"].includes(r.status);
  return (
    <>
      <PageHeader
        title={`${r.project.name} · ${r.author.name}`}
        subtitle={
          <>
            <DateText value={r.workDate} /> ·{" "}
            <Link href="/reports" className="tap-area hover:underline">
              {t("title")}
            </Link>
          </>
        }
        actions={
          <>
            <FlagChips flags={r.flags} />
            <ReportStatus status={r.status} />
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="space-y-3">
            <h2 className="font-display text-lg text-ink-900">{td("tasks")}</h2>
            {r.tasks.length === 0 ? <p className="text-sm text-ink-500">{tt("empty")}</p> : null}
            <ul className="divide-y divide-ink-100">
              {r.tasks.map((x) => (
                <li key={x.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-ink-900">{x.title}</p>
                    <span className="flex gap-1">
                      <UrgentChip priority={x.priority} />
                      {x.addedBySelf ? <StatusChip tone="gold">{tt("addedBySelf")}</StatusChip> : null}
                      <StatusChip
                        tone={x.status === "DONE" ? "success" : x.status === "BLOCKED" ? "warning" : "neutral"}
                      >
                        {tt(`statuses.${x.status}`)}
                      </StatusChip>
                    </span>
                  </div>
                  <p className="text-xs text-ink-500">
                    {x.estimateLine ? x.estimateLine.descriptionSnapshotAr : ""}
                    {x.expectedQty ? ` · ${tt("expected", { qty: formatQty(x.expectedQty) })}` : ""}
                    {x.doneQty ? ` · ${tt("doneQty", { qty: formatQty(x.doneQty) })}` : ""}
                    {x.contractor ? ` · ${td("contractor", { name: x.contractor.name })}` : ""}
                  </p>
                  {x.blockedReason ? <p className="text-sm text-warning-700">{x.blockedReason}</p> : null}
                  {x.checklist.length ? (
                    <div className="text-sm text-ink-700">
                      <p className="text-xs text-ink-500">
                        {tt("checklistCount", {
                          done: x.checklist.filter((c) => c.done).length,
                          total: x.checklist.length,
                        })}
                      </p>
                      <ul>
                        {x.checklist.map((c, k) => (
                          <li key={k} className={c.done ? "text-ink-500" : "text-warning-700"}>
                            {c.done ? "✓" : "✗"} {c.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <Thumbs ids={x.media.map((m) => m.id)} alt={x.title} />
                </li>
              ))}
            </ul>
          </Card>
          <Card className="space-y-3">
            {(
              [
                ["summary", r.summary],
                ["problems", r.problems],
                ["tomorrow", r.tomorrowNeeds],
                ["incompleteReason", r.incompleteReason],
              ] as const
            ).map(([k, v]) =>
              v ? (
                <div key={k}>
                  <p className="text-sm font-medium text-ink-700">{td(k)}</p>
                  <p className="whitespace-pre-line text-ink-900">{v}</p>
                </div>
              ) : null,
            )}
            {r.requests.length ? (
              <div>
                <p className="text-sm font-medium text-ink-700">{td("requests")}</p>
                <ul className="space-y-1">
                  {r.requests.map((q) => (
                    <li key={q.id} className="flex flex-wrap items-center gap-2 text-ink-900">
                      <span className="min-w-0 flex-1">
                        {q.lines.map((l) => `${l.material} ${formatQty(l.qty)} ${l.unit}`).join(" + ")}
                      </span>
                      <StatusChip tone={q.status === "PENDING" ? "warning" : "neutral"}>
                        {t(`requestStatuses.${q.status}`)}
                      </StatusChip>
                    </li>
                  ))}
                </ul>
                <Link href={`/projects/${r.project.id}/store?tab=requests`} className="tap-area text-sm underline">
                  {td("openRequests")}
                </Link>
              </div>
            ) : null}
            {r.workersCount !== null ? (
              <p className="text-sm text-ink-700">
                {td("workers")}: <bdi className="tabular">{r.workersCount}</bdi>
              </p>
            ) : null}
            <div>
              <p className="text-sm font-medium text-ink-700">{td("photos")}</p>
              {r.media.length ? (
                <Thumbs ids={r.media.map((m) => m.id)} alt={td("photos")} />
              ) : (
                <p className="text-sm text-ink-500">{td("noPhotos")}</p>
              )}
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card className="space-y-2">
            <h2 className="font-display text-lg text-ink-900">{td("sessions")}</h2>
            <ul className="space-y-1 text-sm text-ink-700">
              {r.sessions.map((s, k) => (
                <li key={k}>
                  <span className="tabular">
                    {time.format(s.checkInAt)} – {s.checkOutAt ? time.format(s.checkOutAt) : "…"}
                  </span>
                  {s.autoClosed ? ` · ${td("autoClosed")}` : ""}
                </li>
              ))}
            </ul>
            <h2 className="pt-2 font-display text-lg text-ink-900">{td("issued")}</h2>
            {r.issued.length === 0 ? (
              <p className="text-sm text-ink-500">{td("noIssued")}</p>
            ) : (
              <ul className="space-y-1 text-sm text-ink-700">
                {r.issued.map((m) => (
                  <li key={m.id}>
                    {m.material} · <bdi className="tabular">{formatQty(m.qty)}</bdi> {m.unit}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="space-y-3">
            {open && can(ctx, "report.review") ? (
              <ReviewForm reportId={r.id} status={r.status} />
            ) : (
              <>
                {r.reviewedBy ? (
                  <p className="text-sm text-ink-700">{td("reviewedBy", { name: r.reviewedBy.name })}</p>
                ) : null}
                {r.reviewComment ? <p className="text-ink-900">{r.reviewComment}</p> : null}
                {r.clientNote ? (
                  <p className="text-sm text-ink-700">
                    {td("clientNote")}: {r.clientNote}
                  </p>
                ) : null}
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
