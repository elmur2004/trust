import { expireSentVersions } from "@/modules/estimates/service";
import type { Handler } from "../registry";

/** estimates.expire (01:00 Cairo): SENT versions past validUntil become EXPIRED. */
export const estimatesExpire: Handler<"estimates.expire"> = async () => {
  const r = await expireSentVersions();
  if (r.expired) console.log(`[estimates.expire] ${r.expired} versions expired`);
};
