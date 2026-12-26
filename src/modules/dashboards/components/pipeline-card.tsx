/** Clients per stage now, who entered this month and last, and how many moved on. Each count opens its list. */
import Link from "next/link";
import { useTranslations } from "next-intl";

export interface PipelineStage {
  stage: string;
  now: number;
  thisMonth: number;
  lastMonth: number;
  conversion: number | null;
}

export function PipelineCard({ stages }: { stages: PipelineStage[] }) {
  const t = useTranslations("dashboard.funnel");
  const ts = useTranslations("crm.stages");
  const th = "py-1 ps-3 text-end font-medium";
  const td = "py-1 ps-3 text-end tabular";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg text-ink-900">{t("title")}</h2>
        <Link href="/clients" className="flex min-h-11 items-center text-sm text-ink-700 underline">
          {t("all")}
        </Link>
      </div>
      {stages.every((s) => s.now === 0) ? (
        <p className="text-sm text-ink-500">{t("empty")}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("title")}</caption>
              <thead>
                <tr className="text-xs text-ink-500">
                  <th scope="col" className="py-1 text-start font-medium">
                    {t("stage")}
                  </th>
                  <th scope="col" className={th}>
                    {t("now")}
                  </th>
                  <th scope="col" className={th}>
                    {t("thisMonth")}
                  </th>
                  <th scope="col" className={th}>
                    {t("lastMonth")}
                  </th>
                  <th scope="col" className={th}>
                    {t("conversion")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {stages.map((s) => (
                  <tr key={s.stage} className="border-t border-ink-100">
                    <th scope="row" className="py-1 text-start font-normal text-ink-900">
                      {ts(s.stage)}
                    </th>
                    <td className="ps-3 text-end tabular">
                      <Link
                        href={`/clients?stage=${s.stage}&view=table`}
                        aria-label={`${ts(s.stage)}: ${s.now}`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-end font-medium text-ink-900 underline"
                      >
                        {s.now}
                      </Link>
                    </td>
                    <td className={td}>{s.thisMonth}</td>
                    <td className={td}>{s.lastMonth}</td>
                    <td className={td}>{s.conversion === null ? "—" : <bdi dir="ltr">{s.conversion}%</bdi>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-500">{t("hint")}</p>
        </>
      )}
    </div>
  );
}
