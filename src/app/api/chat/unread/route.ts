import { requireCtx } from "@/lib/auth/session";
import { ok, route } from "@/lib/http/route";
import { unreadCounts } from "@/modules/chat/repo";

export const dynamic = "force-dynamic";

/** GET /api/chat/unread — the badges of the three apps: `{ total, conversations, projects }`. */
export const GET = route(async () => ok(await unreadCounts(await requireCtx())));
