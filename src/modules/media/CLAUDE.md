# media — الصور والملفات

Spec: `docs/modules/10-chat-media.md` ("Media"); defaults `docs/plans/phase-6.md` (Q11–Q17).

- Uploads: `service.uploadImage` (field photos, idempotent by clientMutationId) and `storeImage` (attendance writes
  the row in its own transaction). sharp → WebP ≤ 2560 px + 400 px thumbnail + dHash (`process.ts`, `hash.ts`).
- Access: `readableMedia` — stored PDFs never by id (only `/api/pdf`); uploader; office roles; scoped roles only
  non-selfie, non-hidden photos of their sites; clients only CLIENT_APPROVED PHOTO of their own project or a
  non-hidden photo staff attached in its client chat, 423 while the portal is locked (`portal/lock.ts`). Clients
  get the watermarked copy (`gallery.clientCopyKey`, generated once into `watermarkKey`). Purged selfies → 410.
  Receipts (RECEIPT) are read by the uploader and finance roles only.
- Gallery (`gallery.ts`): `projectPhotos`, `publishToClient` (MediaPublication + CLIENT_APPROVED + photos_published
  card in the client chat + notification), `unpublish`, `hidePhoto`, `unhidePhoto`, `suggestForClient`,
  `zipEntries` (≤ `media.zipMaxFiles`, streamed by `zip.ts`).
- Retention (`retention.ts`): selfies after `media.selfieRetentionMonths` → file deleted, `purgedAt` set.
- DB: never deleted; file/capture/owner fixed; watermark key set once; CLIENT_APPROVED only for PHOTO with a
  publication of the same project; links (task, report, publication) stay inside the asset's project; selfies
  always INTERNAL.
- Tests: `__tests__/gallery.int.test.ts`, `e2e/reports-gallery.spec.ts`, `e2e/tasks.field.mobile.spec.ts` (offline).
