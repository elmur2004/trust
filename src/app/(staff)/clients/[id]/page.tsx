import { notFound } from "next/navigation";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { listRegions } from "@/modules/catalog/repo";
import { ClientProfileScreen } from "@/modules/crm/components/client-profile";
import { getClientProfile, staffOptions } from "@/modules/crm/repo";

export const generateMetadata = titleFrom("crm", "profile");

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ visit?: string }>;
}) {
  const ctx = await requirePermission("client.view");
  const { id } = await params;
  const p = await getClientProfile(ctx, id);
  if (!p) notFound();
  const [staff, regions, { visit }] = await Promise.all([
    staffOptions(ctx),
    can(ctx, "catalog.view") ? listRegions(ctx) : Promise.resolve([]),
    searchParams,
  ]);
  return (
    <ClientProfileScreen
      p={p}
      regions={regions.map((r) => ({ id: r.id, nameAr: r.nameAr }))}
      staff={staff.map((u) => ({ id: u.id, name: u.name }))}
      canManage={can(ctx, "client.manage")}
      canQuote={can(ctx, "quotation.manage")}
      canAccount={can(ctx, "user.manageClientAccounts")}
      openVisit={visit ?? null}
    />
  );
}
