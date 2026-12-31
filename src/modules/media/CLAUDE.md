# media — الصور والملفات

Spec: `docs/modules/10-chat-media.md` ("Media"); defaults `docs/plans/phase-6.md` (Q11–Q17).

- Uploads: `service.uploadImage` (field photos, idempotent by clientMutationId) and `storeImage` (attendance writes
  the row in its own transaction). sharp → WebP ≤ 2560 px + 400 px thumbnail + dHash (`process.ts`, `hash.ts`).
- Access: `readableMedia` — stored PDFs never by id (only `/api/pdf`); uploader; office roles; scoped roles only
  non-selfie, non-hidden photos of their sites; clients only CLIENT_APPROVED PHOTO of their own project or a
  non-hidden photo staff attached in its client chat, 423 while the portal is locked (`portal/lock.ts`). Clients
  get the watermarked copy (`gallery.clientCopyKey`, generated once into `watermarkKey`). Purged selfies → 410.
  Receipts (RECEIPT) are read by the uploader and finance roles only.
- **Stock proof**: the goods photo and the signature of a stock movement open for whoever may see that store
  (`stock.view` on its project; `inventory.view`, so the storekeeper, for every store). Never clients; supplier bills
  and custody receipts are not linked to movements and stay closed.
- Gallery (`gallery.ts`): `projectPhotos`/`countPhotos` (paged by `take`, no cap), `publishToClient`
  (MediaPublication + CLIENT_APPROVED + optional `estimateSectionId` + photos_published card + notification),
  `unpublish`, `hidePhoto`, `unhidePhoto`, `dayPhotos` + `suggestFromSite` (field mark, idempotent, by media id or the
  upload's clientMutationId; a published photo is left alone), `zipEntries`.
- **The photo of a deleted chat message** leaves the gallery, day photos, ZIP and counts, and cannot be suggested or
  published. One already published stays (client and office gallery) until the office takes it back; the office can
  always open the file by its id.
- A bulk action takes only the picked photos that are on screen (`selection.ts`, also the report queue).
- **What a client uploads is theirs**: never in the gallery, ZIP, suggestion or publication (filtered by uploader role).
- ZIP: at most `media.zipMaxFiles` per file; more comes as numbered parts (`links.zipLinks`, `?part=n`); a refused
  link opened by a person answers an Arabic page, not JSON.
- Sections: a photo's section is `estimateSectionId` (manager, at publishing), else its task's line's section
  (`portal/dto.portal.photoSection`). Portal: `portalGallery(ctx, projectId, take, {section})`, `portalGalleryInfo`.
- Screens: staff `components/gallery.tsx` + `office-upload.tsx` (several files, `fromLibrary`), field
  `field-photos.tsx` (logic in `day-photos.ts`), client `portal-gallery.tsx` (date/section, viewer, selection).
- Capture: the camera stamps `takenAt` at the shutter and adds `lat`/`lng` only when location is already allowed
  (`src/field/position.ts`); a `takenAt` in the future is replaced by the server's time.
- `/api/media/:id` answers `X-Accel-Redirect` when `MEDIA_ACCEL=1`; nginx keeps the app's Cache-Control.
- Not built (recorded decision): chunked upload — each photo is small and retried by the outbox.
- **Pictures of an estimate** are PHOTO assets with no project, linked by `EstimatePhoto`: added in
  `estimates/photo-service.ts`, opened by their uploader and the office roles, never in a gallery or the portal; the
  client gets them inside the PDF.
- Retention (`retention.ts`): selfies after `media.selfieRetentionMonths` → file deleted, `purgedAt` set.
- DB: never deleted; file/capture/owner fixed; watermark key set once; CLIENT_APPROVED only for PHOTO with a
  publication of the same project; links (task, report, publication) stay inside the asset's project; selfies
  always INTERNAL.
- Tests: `__tests__/{gallery,photos,routes,upload}.int.test.ts`, `{links,day-photos}.test.ts`, `e2e/reports-gallery.spec.ts`, `e2e/tasks.field.mobile.spec.ts` (offline).
