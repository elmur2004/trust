# M12 + M13 — Project chats and media

## Chats
- Two `Conversation`s per project, created automatically: `CLIENT` (client + project staff + accountant) and `INTERNAL` (staff only).
- Messages: text, images, files, voice notes (phase 2), system cards (invoice request, payment received, change order to approve, photo set published).
- Read receipts per member, unread counts, mentions (@).
- Realtime: Server-Sent Events from a route handler backed by Postgres `LISTEN/NOTIFY` (no extra infrastructure); fall back to polling every 15 s.
- Push notification on new message when the user is not active.
- The internal chat is never exposed to client DTOs; tested.

## Media
- `MediaAsset`: owner, project, kind (PHOTO, DOCUMENT, SIGNATURE, RECEIPT, SELFIE), storage key, mime, size, width/height, `takenAt` (from capture stamp), lat/lng (from capture), perceptual hash, `visibility` (`INTERNAL`, `PENDING_CLIENT`, `CLIENT_APPROVED`, `HIDDEN`), links (task, report, movement, custody, check-in).
- Upload: chunked/resumable from the field app (offline outbox). Server: virus-size limits, sharp → WebP original (max 2560 px), thumbnail 400 px, compute pHash, strip EXIF on client copies.
- Client copies get a watermark (TRUST mark + date) generated lazily and cached.
- Storage: `StorageDriver` interface; `LocalDiskDriver` writes to `/data/media/{yyyy}/{mm}/{uuid}.webp`. Files are served by `GET /api/media/:id` (auth + scope + portal lock check) → nginx `X-Accel-Redirect` to the internal location. Never under `/public`.
- **Approval for client** (Facebook-admin style): the manager opens the project gallery in selection mode, sees all internal photos (e.g. 50), selects 10, "نشر للعميل" → `CLIENT_APPROVED` + optional caption + a system card in the client chat.
- Mass download: select → zip streamed with archiver (staff: originals; client: watermarked approved only). Large zips are built by the worker and delivered as a download link.
- Retention: selfies kept 12 months then deleted (setting); everything else kept.

## Acceptance
- A client can never fetch an asset that is not CLIENT_APPROVED for their project (test by id guessing).
- Uploading 30 photos on a 3G-throttled connection completes via the outbox after reconnect without duplicates (clientMutationId).
