import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { zipEntries } from "@/modules/media/gallery";
import { zipStream } from "@/modules/media/zip";

export const dynamic = "force-dynamic";

/**
 * GET /api/media/zip?projectId=…[&ids=a,b,c] — streamed ZIP. Staff: the selected site photos; client: the
 * watermarked approved photos of their own project (423 while the portal is locked).
 */
export const GET = route(async (req) => {
  const ctx = await requireCtx();
  const u = new URL(req.url);
  const ids = u.searchParams.get("ids");
  const { name, entries } = await zipEntries(ctx, {
    projectId: u.searchParams.get("projectId") ?? "",
    mediaIds: ids ? ids.split(",").filter(Boolean) : undefined,
  });
  return new Response(await zipStream(entries), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
});
