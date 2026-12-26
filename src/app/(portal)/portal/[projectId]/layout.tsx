import { getTranslations } from "next-intl/server";
import { PortalLockedScreen } from "@/components/shells/portal-locked-screen";
import { requirePortalCtx } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dmy } from "@/lib/time";
import { PortalPdfButton } from "@/modules/portal/components/pdf-button";
import { portalLockState } from "@/modules/portal/repo";
import { getSettings } from "@/modules/settings/service";

export const dynamic = "force-dynamic";

/**
 * Portal lock guard (docs/modules/09 "Portal lock"): while the project is locked, every page of it shows only the
 * polite invoice card — no progress, gallery, chat or media URLs. The data routes answer 423 on their own as well.
 */
export default async function PortalProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const ctx = await requirePortalCtx();
  const { projectId } = await params;
  const lock = await portalLockState(ctx, projectId); // 404 for someone else's project
  if (!lock) return <>{children}</>;
  const t = await getTranslations("portalPages");
  const s = await getSettings(db, ["company.name", "company.address", "company.phone"]);
  const company = String(s["company.name"] ?? "");
  const address = String(s["company.address"] ?? "");
  const phone = String(s["company.phone"] ?? "");
  return (
    <PortalLockedScreen
      amountDue={lock.amountDue}
      invoiceNumber={lock.invoiceNumber ?? undefined}
      instructions={
        <div className="space-y-3">
          {lock.message ? <p className="text-ink-900">{lock.message}</p> : null}
          {lock.dueDate ? <p>{t("dueOn", { date: dmy(lock.dueDate) })}</p> : null}
          <div>
            <p className="font-medium text-ink-900">{t("payInstructions")}</p>
            <p className="whitespace-pre-line">{lock.instructions ?? t("payAtOffice")}</p>
            {company || address ? <p className="mt-1">{[company, address].filter(Boolean).join(" — ")}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {lock.invoiceId ? (
              <PortalPdfButton
                url={`/api/pdf/invoice/${lock.invoiceId}`}
                label={t("invoicePdf")}
                className="h-11 rounded-full"
              />
            ) : null}
            {phone ? (
              <a
                href={`tel:${phone}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink-950 px-4 text-cream"
              >
                {t("call")}
                <bdi dir="ltr">{phone}</bdi>
              </a>
            ) : null}
          </div>
        </div>
      }
    />
  );
}
