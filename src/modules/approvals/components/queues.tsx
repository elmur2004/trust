"use client";
/** Waiting work that is decided on its own screen: the photos, change orders and phones, each with the way there. */
import { useTranslations } from "next-intl";
import Link from "next/link";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import type { changeOrdersWaiting, devicesWaiting, suggestedPhotos } from "../repo";
import { Waiting } from "./inbox";

export type OtherList =
  | { kind: "MEDIA_PUBLISH"; rows: Awaited<ReturnType<typeof suggestedPhotos>> }
  | { kind: "CHANGE_ORDER"; rows: Awaited<ReturnType<typeof changeOrdersWaiting>> }
  | { kind: "DEVICE"; rows: Awaited<ReturnType<typeof devicesWaiting>> };

const open = buttonVariants({ variant: "secondary" });

export function OtherQueueList({ list }: { list: OtherList }) {
  const t = useTranslations("approvals");
  if (list.rows.length === 0) return <EmptyState title={t("emptyType")} />;
  const cards =
    list.kind === "MEDIA_PUBLISH"
      ? list.rows.map((g) => ({
          key: g.project.id,
          title: g.project.name,
          hours: g.waitingHours,
          body: (
            <>
              <p className="text-sm text-ink-500">{t("photosCount", { n: g.count })}</p>
              <ul className="flex flex-wrap gap-2">
                {g.photoIds.map((id, n) => (
                  <li key={id}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
                    <img
                      src={`/api/media/${id}?thumb=1`}
                      alt={t("photoN", { n: n + 1, subject: g.project.name })}
                      loading="lazy"
                      className="size-24 rounded-xl object-cover"
                    />
                  </li>
                ))}
              </ul>
            </>
          ),
          action: (
            <Link href={`/projects/${g.project.id}/photos?v=PENDING_CLIENT`} className={open}>
              {t("reviewPhotos")}
            </Link>
          ),
        }))
      : list.kind === "CHANGE_ORDER"
        ? list.rows.map((c) => ({
            key: c.id,
            title: c.title,
            hours: c.waitingHours,
            body: (
              <>
                <p className="text-sm text-ink-500">
                  {c.project.name} · <bdi dir="ltr">{c.number}</bdi>
                </p>
                <p className="font-display text-lg text-ink-900">
                  <MoneyText value={c.total} />
                </p>
              </>
            ),
            action: (
              <Link href={`/projects/${c.project.id}/change-orders`} className={open}>
                {t("openChangeOrder")}
              </Link>
            ),
          }))
        : list.rows.map((d) => ({
            key: d.id,
            title: d.userName,
            hours: d.waitingHours,
            body: d.label ? <p className="text-sm break-words text-ink-500">{d.label}</p> : null,
            action: d.employeeId ? (
              <Link href={`/hr/employees/${d.employeeId}`} className={open}>
                {t("openEmployee")}
              </Link>
            ) : (
              <p className="text-sm text-ink-500">{t("noEmployee")}</p>
            ),
          }));
  return (
    <>
      <p className="mb-3 text-sm text-ink-700">{t(`listHint.${list.kind}`)}</p>
      <ul className="grid gap-3 md:gap-4 lg:grid-cols-2">
        {cards.map((c) => (
          <li key={c.key}>
            <Card className="flex h-full flex-col gap-3" data-testid="queue-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-medium text-ink-900">{c.title}</h2>
                <Waiting hours={c.hours} />
              </div>
              {c.body}
              <div className="mt-auto pt-2">{c.action}</div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
