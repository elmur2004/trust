import { PortalShell } from "@/components/shells/portal-shell";
import { requireShell } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * Portal guard. Phase 7 adds the lock check here (getActiveLock → <PortalLockedScreen/> instead of children)
 * and in /api/media, chat and SSE routes (HTTP 423).
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireShell("portal");
  return <PortalShell user={{ name: ctx.name ?? "" }}>{children}</PortalShell>;
}
