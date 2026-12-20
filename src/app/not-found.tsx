import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/trust/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default async function NotFound() {
  const t = await getTranslations();
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-md rounded-card bg-surface shadow-card">
        <EmptyState
          as="h1"
          title={t("errors.NOT_FOUND")}
          action={
            <Link href="/" className={buttonVariants({ variant: "secondary" })}>
              {t("auth.noAccess.back")}
            </Link>
          }
        />
      </div>
    </main>
  );
}
