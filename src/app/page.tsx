import { redirect } from "next/navigation";
import { getCtx } from "@/lib/auth/session";
import { homeFor } from "@/lib/auth/routing";

/** `/` routes by role: staff → /dashboard, engineer/storekeeper/designer → /field, client → /portal. */
export default async function Home() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  if (ctx.mustChangePassword) redirect("/change-password");
  redirect(homeFor(ctx.role));
}
