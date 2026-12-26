import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can, canManageAccount, ROLES } from "@/lib/auth/permissions";
import { getCtx } from "@/lib/auth/session";
import { titleFrom } from "@/lib/i18n/metadata";
import { listUsers } from "@/modules/users/repo";
import { UsersScreen } from "@/modules/users/components/users-screen";

export const generateMetadata = titleFrom("users", "title");

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (ctx.mustChangePassword) redirect("/change-password");
  if (!can(ctx, "user.manageStaff") && !can(ctx, "user.manageClientAccounts")) redirect("/no-access");

  const t = await getTranslations("users");
  const { q } = await searchParams;
  const users = await listUsers(ctx, { q: q?.slice(0, 80) });
  const manageableRoles = ROLES.filter((r) => canManageAccount(ctx.role, r));

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <UsersScreen
        users={users}
        meId={ctx.userId}
        manageableRoles={manageableRoles}
        canRevoke={can(ctx, "user.revokeSessions")}
      />
    </>
  );
}
