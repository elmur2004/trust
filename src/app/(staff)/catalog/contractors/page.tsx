import { getTranslations } from "next-intl/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { ContractorRates } from "@/modules/catalog/components/contractor-rates";
import { CrudScreen } from "@/modules/catalog/components/crud-screen";
import { listContractors, listRegions } from "@/modules/catalog/repo";

export const generateMetadata = titleFrom("catalog", "tabs.contractors");

export default async function ContractorsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requirePermission("catalog.view");
  const t = await getTranslations();
  const { q } = await searchParams;
  const [rows, regions] = await Promise.all([listContractors(ctx, { q, includeArchived: true }), listRegions(ctx)]);
  const regionName = new Map(regions.map((r) => [r.id, r.nameAr]));
  return (
    <CrudScreen
      kind="contractor"
      canEdit={can(ctx, "catalog.edit")}
      searchPlaceholder={t("catalog.contractors.searchPlaceholder")}
      labels={{
        title: t("catalog.tabs.contractors"),
        new: t("catalog.contractors.new"),
        empty: t("catalog.contractors.empty"),
        saved: t("catalog.contractors.saved"),
      }}
      columns={[
        { label: t("common.name") },
        { label: t("catalog.contractors.trades") },
        { label: t("catalog.contractors.regions") },
        { label: t("common.phone"), ltr: true },
        { label: t("catalog.contractors.rating"), numeric: true },
        { label: t("catalog.contractors.specialRates") },
      ]}
      defaults={{ trades: [], regionIds: [] }}
      fields={[
        { name: "name", label: t("common.name"), type: "text", required: true },
        {
          name: "trades",
          label: t("catalog.contractors.trades"),
          type: "tags",
          hint: t("catalog.contractors.tradesHint"),
        },
        {
          name: "regionIds",
          label: t("catalog.contractors.regions"),
          type: "multi",
          options: regions.map((r) => ({ value: r.id, label: r.nameAr })),
        },
        { name: "phone", label: t("common.phone"), type: "text", ltr: true },
        { name: "rating", label: t("catalog.contractors.rating"), type: "int", min: 1, max: 5 },
        { name: "notes", label: t("common.notes"), type: "textarea" },
      ]}
      rows={rows.map((c) => ({
        id: c.id,
        active: c.isActive,
        name: c.name,
        cells: [
          c.name,
          c.trades.join(t("common.listSeparator")),
          c.regions
            .map((r) => regionName.get(r.regionId))
            .filter(Boolean)
            .join(t("common.listSeparator")),
          c.phone,
          c.rating ? String(c.rating) : null,
          <ContractorRates
            key="rates"
            contractorId={c.id}
            name={c.name}
            count={c._count.laborRates}
            regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
            canEdit={can(ctx, "catalog.edit") && c.isActive}
          />,
        ],
        form: {
          name: c.name,
          trades: c.trades,
          regionIds: c.regions.map((r) => r.regionId),
          phone: c.phone ?? "",
          rating: c.rating,
          notes: c.notes ?? "",
        },
      }))}
    />
  );
}
