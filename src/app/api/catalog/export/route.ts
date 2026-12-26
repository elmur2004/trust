import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { todayCairo } from "@/lib/time";
import { exportCatalog, EXPORT_KINDS } from "@/modules/catalog/export";

export const dynamic = "force-dynamic";

/** GET /api/catalog/export?kind=materials|items — the price lists as a file the import reads back. */
export const GET = route(async (req) => {
  const ctx = await requireCtx();
  const kind = z.enum(EXPORT_KINDS).parse(new URL(req.url).searchParams.get("kind"));
  // exportCatalog asserts catalog.view
  return new Response(await exportCatalog(ctx, kind), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${kind}-${todayCairo()}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
});
