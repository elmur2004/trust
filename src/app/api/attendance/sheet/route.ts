import { z } from "zod";
import { requireCtx } from "@/lib/auth/session";
import { route } from "@/lib/http/route";
import { monthSheetXlsx } from "@/modules/attendance/export";

export const dynamic = "force-dynamic";

/** GET /api/attendance/sheet?month=YYYY-MM — the month sheet and totals as XLSX. */
export const GET = route(async (req) => {
  const ctx = await requireCtx();
  const month = z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .parse(new URL(req.url).searchParams.get("month"));
  const { filename, buf } = await monthSheetXlsx(ctx, month);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
});
