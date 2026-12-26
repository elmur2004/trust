import { redirect } from "next/navigation";
import { requirePortalCtx } from "@/lib/auth/session";
import { listMyProjects } from "@/modules/portal/repo";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "portalGallery");

/** Phase 6 address: the gallery now lives under each project. */
export default async function PortalGalleryRedirect() {
  const ctx = await requirePortalCtx();
  const projects = await listMyProjects(ctx);
  redirect(projects.length === 1 ? `/portal/${projects[0]!.id}/gallery` : "/portal");
}
