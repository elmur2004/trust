/** Small finance rules the screens and the services share. Pure: safe in the browser. */
import { addDays } from "@/lib/time";

/** Methods that leave a paper: a payment by one of them is recorded with its photo or PDF. */
export const RECEIPT_REQUIRED_METHODS: readonly string[] = ["BANK_TRANSFER", "INSTAPAY", "CHEQUE"];

/** "Allow until": from tomorrow (today's override would already be over tonight) to `maxDays` ahead. */
export const overrideRange = (today: string, maxDays: number) => ({
  min: addDays(today, 1),
  max: addDays(today, maxDays),
});
