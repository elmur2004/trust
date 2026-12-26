/** A receipt file for tests: a payment by transfer, InstaPay or cheque needs one. */
import { randomUUID } from "node:crypto";
import type { Ctx } from "@/lib/auth/permissions";
import { uploadFile } from "@/modules/media/service";

export const receiptFor = async (ctx: Ctx) =>
  (
    await uploadFile(ctx, {
      data: Buffer.from(`%PDF-1.4\n% ${randomUUID()}\n%%EOF\n`),
      mime: "application/pdf",
      fileName: "إيصال.pdf",
      kind: "RECEIPT",
      clientMutationId: randomUUID(),
    })
  ).mediaId;
