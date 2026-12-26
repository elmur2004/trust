import { Plus } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { BillsScreen } from "@/modules/inventory/bills/components/bills-list";
import { billFilterOptions, listBills, unbilledReceipts } from "@/modules/inventory/bills/repo";

export const generateMetadata = titleFrom("supplierBills", "title");

export default async function BillsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; supplier?: string; site?: string; month?: string; page?: string }>;
}) {
  const ctx = await requirePermission("finance.view");
  const t = await getTranslations("supplierBills");
  const p = await searchParams;
  const tab = p.tab === "receipts" ? "receipts" : "bills";
  const page = Math.max(1, Number(p.page) || 1);
  const filters = { supplierId: p.supplier, projectId: p.site, month: p.month };
  const [bills, receipts, choices] = await Promise.all([
    tab === "bills" ? listBills(ctx, { ...filters, page }) : null,
    unbilledReceipts(ctx, { ...filters, page: tab === "receipts" ? page : 1 }),
    billFilterOptions(ctx),
  ]);
  const manage = can(ctx, "finance.manage");
  const query = new URLSearchParams(
    Object.entries({ supplier: p.supplier, site: p.site, month: p.month }).filter((e): e is [string, string] => !!e[1]),
  ).toString();
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          manage ? (
            <Button asChild>
              <Link href={`/finance/bills/new${p.supplier ? `?supplier=${encodeURIComponent(p.supplier)}` : ""}`}>
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          ) : null
        }
      />
      <BillsScreen
        tab={tab}
        bills={bills}
        receipts={tab === "receipts" ? receipts : null}
        waiting={receipts.total}
        page={page}
        choices={choices}
        query={query}
        canManage={manage}
      />
    </>
  );
}
