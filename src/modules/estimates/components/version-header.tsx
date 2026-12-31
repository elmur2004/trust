import Link from "next/link";
import { useTranslations } from "next-intl";
import type { VersionHead } from "../work-repo";
import { EstimateStatusChip } from "./status";
import { VersionTabs } from "./version-tabs";

/** The top of the pages around an estimate version: which estimate this is, and the way to its other pages. */
export function VersionHeader({ head, subtitle }: { head: VersionHead; subtitle: string }) {
  const t = useTranslations("estimates");
  return (
    <>
      <header className="mb-4">
        <p className="text-sm text-ink-500">
          <Link href={head.isTemplate ? "/estimates/templates" : "/estimates"} className="tap-area hover:underline">
            {head.isTemplate ? t("templates.title") : t("list.title")}
          </Link>
          {head.number ? (
            <>
              {" / "}
              <bdi dir="ltr">
                {head.number} · v{head.versionNo}
              </bdi>
            </>
          ) : null}
        </p>
        <h1 className="mt-1 font-display text-2xl text-ink-900">{head.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
          <EstimateStatusChip status={head.status} />
          {head.clientName ? <span>{head.clientName}</span> : null}
        </div>
      </header>
      <VersionTabs
        estimateId={head.estimateId}
        versionNo={head.versionNo}
        versions={head.versions.length}
        isTemplate={head.isTemplate}
      />
      <p className="mb-6 max-w-prose text-sm text-ink-500">{subtitle}</p>
    </>
  );
}
