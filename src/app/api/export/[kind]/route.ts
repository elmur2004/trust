import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { buildExport, EXPORT_KINDS } from "./build";

export const dynamic = "force-dynamic";

/** GET /api/export/<kind>?…the page's filters — the list as an Excel file. Each kind checks its page's permission. */
export const GET = route<{ kind: string }>(async (req, { params }) => {
  const ctx = await requireCtx();
  const kind = z.enum(EXPORT_KINDS).parse((await params).kind);
  const query = Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== ""));
  const file = await buildExport(ctx, kind, query);
  return new Response(new Uint8Array(file.buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${file.filename}"`,
      "cache-control": "private, no-store",
      ...(file.truncated ? { "x-export-truncated": "1" } : {}),
    },
  });
});
