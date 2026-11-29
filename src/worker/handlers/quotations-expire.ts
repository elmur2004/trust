import { expireSentQuotations } from "@/modules/quotations/service";
import type { Handler } from "../registry";

/** quotations.expire (01:05 Cairo): SENT quotations past validUntil become EXPIRED. */
export const quotationsExpire: Handler<"quotations.expire"> = async () => {
  const r = await expireSentQuotations();
  if (r.expired) console.log(`[quotations.expire] ${r.expired} quotations expired`);
};
