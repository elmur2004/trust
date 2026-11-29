import { todayCairo } from "@/lib/time";
import { evaluateAll } from "@/modules/finance/lock";
import { purgeOldSelfies } from "@/modules/media/retention";
import { markMissing } from "@/modules/reports/service";
import { generateRecurring } from "@/modules/tasks/service";
import type { Handler } from "../registry";

/** reports.mark-missing (02:00 Cairo): worked days without a report → MISSING (catch-up 3 days). */
export const reportsMarkMissing: Handler<"reports.mark-missing"> = async () => {
  const r = await markMissing();
  console.log(`[reports.mark-missing] created ${r.created}`);
};

/** tasks.generate-recurring (00:30 Cairo): today's tasks from active templates. */
export const tasksGenerateRecurring: Handler<"tasks.generate-recurring"> = async () => {
  const r = await generateRecurring(todayCairo());
  console.log(`[tasks.generate-recurring] created ${r.created}`);
};

/** media.selfie-retention (03:45 Cairo): selfie files past the retention period are deleted; rows stay. */
export const mediaSelfieRetention: Handler<"media.selfie-retention"> = async () => {
  const r = await purgeOldSelfies();
  if (r.purged) console.log(`[media.selfie-retention] purged ${r.purged}`);
};

/** finance.lock-suggestions (02:30 Cairo): lock rules per project → suggestions for the accountant (never a lock). */
export const financeLockSuggestions: Handler<"finance.lock-suggestions"> = async () => {
  const r = await evaluateAll();
  console.log(`[finance.lock-suggestions] ${r.projects} projects, ${r.created} new suggestions`);
};
