/**
 * PDF documents: cache key per (document, variant, content), render in the worker, store via StorageDriver as a
 * MediaAsset(kind PDF). The download route only serves or enqueues; it never renders in the web process.
 */
import { createElement, type ReactElement } from "react";
import type { db as Db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { buildEstimatePdfData } from "@/modules/estimates/pdf-data";
import type { PdfVariant } from "@/modules/estimates/schema";
import { buildPayslipPdfData } from "@/modules/payroll/pdf-data";
import { buildInvoicePdfData, buildQuotationPdfData } from "@/modules/quotations/pdf-data";
import { estimatePdfKey, pdfKeyFor, type PdfKind } from "./keys";
import { withPhotos } from "./photos";
import { htmlToPdf, toHtml } from "./render";
import { DocumentPdf } from "./templates/document";
import { PayslipPdf } from "./templates/payslip";
import { EstimatePdf } from "./templates/estimate";

export { estimatePdfKey };

type Client = typeof Db;

async function store(client: Client, key: string, requestedById: string, build: () => Promise<ReactElement>) {
  const existing = await client.mediaAsset.findUnique({ where: { storageKey: key }, select: { id: true } });
  if (existing) return existing.id;
  const pdf = await htmlToPdf(toHtml(await build()));
  await storage.put(key, pdf);
  const asset = await client.mediaAsset.upsert({
    where: { storageKey: key },
    update: {},
    create: {
      kind: "PDF",
      storageKey: key,
      mime: "application/pdf",
      sizeBytes: pdf.length,
      uploadedById: requestedById,
      visibility: "INTERNAL",
    },
    select: { id: true },
  });
  return asset.id;
}

export async function renderEstimatePdf(
  client: Client,
  input: { versionId: string; variant: PdfVariant; requestedById: string },
) {
  const key = await estimatePdfKey(client, input.versionId, input.variant);
  if (!key) return null;
  const assetId = await store(client, key, input.requestedById, async () =>
    createElement(EstimatePdf, {
      d: await withPhotos(await buildEstimatePdfData(client, input.versionId, input.variant)),
    }),
  );
  await client.$transaction(async (tx) => {
    const v = await tx.estimateVersion.findUniqueOrThrow({
      where: { id: input.versionId },
      select: { pdfAssetIds: true },
    });
    const ids = { ...((v.pdfAssetIds as Record<string, string> | null) ?? {}), [input.variant]: assetId };
    await tx.estimateVersion.update({ where: { id: input.versionId }, data: { pdfAssetIds: ids } });
  });
  return assetId;
}

export async function renderPayslipPdf(client: Client, input: { id: string; requestedById: string }) {
  const key = await pdfKeyFor(client, "payslip", input.id);
  if (!key) return null;
  const assetId = await store(client, key, input.requestedById, async () =>
    createElement(PayslipPdf, { d: await buildPayslipPdfData(client, input.id) }),
  );
  // the render cache pointer is the one column writable after the run locks
  await client.payslip.update({ where: { id: input.id }, data: { pdfAssetId: assetId } });
  return assetId;
}

export async function renderDocumentPdf(
  client: Client,
  input: { kind: Exclude<PdfKind, "estimate" | "payslip">; id: string; requestedById: string },
) {
  const key = await pdfKeyFor(client, input.kind, input.id);
  if (!key) return null;
  const assetId = await store(client, key, input.requestedById, async () =>
    createElement(DocumentPdf, {
      d:
        input.kind === "quotation"
          ? await buildQuotationPdfData(client, input.id)
          : await buildInvoicePdfData(client, input.id),
    }),
  );
  if (input.kind === "quotation")
    await client.quotation.update({ where: { id: input.id }, data: { pdfAssetId: assetId } });
  else await client.invoice.update({ where: { id: input.id }, data: { pdfAssetId: assetId } });
  return assetId;
}
