import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/trust/page-header";
import { can, canManageAccount, ROLES } from "@/lib/auth/permissions";
import { getCtx } from "@/lib/auth/session";
import { listLinkableClients, listUsers } from "@/modules/users/repo";
import { UsersScreen } from "@/modules/users/components/users-screen";

export const metadata = { title: "المستخدمين" };

export default async function UsersPage() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (ctx.mustChangePassword) redirect("/change-password");
  if (!can(ctx, "user.manageStaff") && !can(ctx, "user.manageClientAccounts")) redirect("/no-access");

  const t = await getTranslations("users");
  const [users, clients] = await Promise.all([
    listUsers(ctx),
    can(ctx, "user.manageClientAccounts") ? listLinkableClients(ctx) : Promise.resolve([]),
  ]);
  const manageableRoles = ROLES.filter((r) => canManageAccount(ctx.role, r));

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <UsersScreen
        users={users}
        clients={clients}
        meId={ctx.userId}
        manageableRoles={manageableRoles}
        canRevoke={can(ctx, "user.revokeSessions")}
      />
    </>
  );
}
