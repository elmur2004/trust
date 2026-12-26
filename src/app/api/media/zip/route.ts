import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { zipEntries } from "@/modules/media/gallery";
import { zipStream } from "@/modules/media/zip";

export const dynamic = "force-dynamic";

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A tap on a download link is a page visit: a refusal (locked, nothing left) is said on a page, never as JSON. */
function refusalPage(message: string, status: number) {
  return new Response(
    `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TRUST</title><body style="font-family:sans-serif;padding:2rem;text-align:center"><p>${escapeHtml(message)}</p><p><a href="/" style="display:inline-block;padding:.75rem 1.5rem">رجوع</a></p></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

/**
 * GET /api/media/zip?projectId=…[&ids=a,b,c][&part=n] — streamed ZIP. Staff: the selected site photos; client: the
 * watermarked approved photos of their own project (423 while the portal is locked). More than `media.zipMaxFiles`
 * photos come as numbered parts.
 */
const download = route(async (req) => {
  const ctx = await requireCtx();
  const u = new URL(req.url);
  const ids = u.searchParams.get("ids");
  const { name, entries } = await zipEntries(ctx, {
    projectId: u.searchParams.get("projectId") ?? "",
    mediaIds: ids ? ids.split(",").filter(Boolean) : undefined,
    part: u.searchParams.get("part") ?? undefined,
  });
  return new Response(await zipStream(entries), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
});

export const GET: typeof download = async (req, context) => {
  const res = await download(req, context);
  if (res.ok || !req.headers.get("accept")?.includes("text/html")) return res;
  const body = (await res.json()) as { messageAr: string };
  return refusalPage(body.messageAr, res.status);
};
