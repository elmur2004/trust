import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { route } from "@/lib/http/route";
import { storage } from "@/lib/storage";
import { clientCopyKey } from "@/modules/media/gallery";
import { readableMedia } from "@/modules/media/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/media/:id[?thumb=1] — auth + scope per asset. Clients get the watermarked copy of approved photos
 * (thumbnails are small and EXIF-free) and 423 while the portal is locked; a purged selfie answers 410.
 */
export const GET = route<{ id: string }>(async (req, { params }) => {
  const ctx = await requireCtx();
  const { id } = z.object({ id: z.string().min(1).max(64) }).parse(await params);
  const m = await readableMedia(ctx, id);
  if (m.purgedAt) throw new DomainError("GONE", "الملف اتمسح بعد مدة الحفظ", 410);
  const thumb = new URL(req.url).searchParams.get("thumb") === "1" && m.thumbKey;
  const key = thumb ? m.thumbKey! : ctx.role === "CLIENT" ? await clientCopyKey(m) : m.storageKey;
  const body = await storage.get(key);
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": m.mime,
      // a client's copy must disappear at once on unpublish or a portal lock
      "cache-control": ctx.role === "CLIENT" ? "no-store" : "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
});
