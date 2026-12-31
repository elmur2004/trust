import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { estimateWorkbook, LAYOUTS } from "@/modules/estimates/xlsx";

export const dynamic = "force-dynamic";

/** GET /api/estimates/:versionId/xlsx?layout=client|internal — estimateWorkbook asserts who may have which layout. */
export const GET = route<{ versionId: string }>(async (req, { params }) => {
  const ctx = await requireCtx();
  const { versionId } = await params;
  const layout = z
    .enum(LAYOUTS)
    .default("client")
    .parse(new URL(req.url).searchParams.get("layout") ?? undefined);
  const file = await estimateWorkbook(ctx, versionId, layout);
  return new Response(new Uint8Array(file.buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${file.filename}"`,
      "cache-control": "private, no-store",
    },
  });
});
