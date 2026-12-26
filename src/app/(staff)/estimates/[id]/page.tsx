/** /estimates/:id (global search, old links) opens the latest version. */
import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { latestVersionNo } from "@/modules/estimates/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "estimate");

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("estimate.view");
  const { id } = await params;
  const n = await latestVersionNo(ctx, id);
  if (!n) notFound();
  redirect(`/estimates/${id}/v/${n}`);
}
