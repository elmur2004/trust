/**
 * What a reviewer saw of a pending spend, as a short token. The engineer may still edit it until it is reviewed, so the
 * review says which copy it is about: one that changed meanwhile is not decided (service.reviewSpends).
 */
import "server-only";
import { createHash } from "node:crypto";

export const spendSeen = (t: {
  amount: { toFixed(n: number): string };
  category: string | null;
  projectId: string | null;
  note: string | null;
  invoiceAssetId: string | null;
}) =>
  createHash("sha1")
    .update(JSON.stringify([t.amount.toFixed(2), t.category, t.projectId, t.note, t.invoiceAssetId]))
    .digest("base64url")
    .slice(0, 16);
