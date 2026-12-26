# chat — الشات

Spec: `docs/modules/10-chat-media.md` (Chats); defaults `docs/plans/phase-7.md` (Q14–Q17).

- **Conversations**: two per project (CLIENT, INTERNAL), created with the project (`ensureConversations`) and never deleted.
- **Access** (`service.assertAccess`, by rule, not member rows):
  - clients: CLIENT chat of their own project only, and `assertPortalOpen` (423 while locked);
  - office roles: everything;
  - site engineers: their projects;
  - storekeepers: the internal chat of projects they are members of;
  - a file sent in a chat follows the chat (`access.ts staffMayOpenChat`, used by `media/service.readableMedia`): a storekeeper never opens a file of the client chat, and a deleted message's file is closed to field roles.
- **Recipients**: `service.chatMembers` (current role plus membership; a cancelled project drops engineers and the client) is the one list for mentions, bell rows and pushes. A role change keeps the `ProjectMember` rows, so never pick recipients by the membership's role.
- Writes only in `service.ts`:
  - `sendMessage`: idempotent by clientMutationId; `retryOf` names earlier ids of the same draft whose answer was lost: files already attached there, and an identical text, are not posted again (the composer's ids: `components/attempt.ts`); up to 5 of the sender's own uploads for the project (PHOTO or DOCUMENT, clients too, never while locked); mentions filtered by `chatMembers`; bell rows in the same tx.
  - `markRead` (also reads the chat's bell rows and sends `{ read }` on the `chat_message` channel) / `markSeen`: `lastSeenAt` suppresses push for a minute.
  - `setMuted`: no push; still counted as unread.
  - `editMessage` / `deleteMessage`: author within `chat.editWindowMinutes`; `chat.moderate` removes others' with a reason (audited, never the text). Delete leaves a tombstone and blanks the bell rows' text.
  - `postCardInTx`: system cards inside the caller's transaction — photos_published, invoice_request, payment_received, change_order.
  - `postPaymentRequest(tx, actorId, invoiceId)`: the invoice_request card of an open invoice, plus the client's notification (none while locked) and audit. The caller checks the permission.
- **Notifications**: a client's message writes one `chat.client_message` row per chat until read for owner, manager and accountant; a mention writes `chat.mention`. Rows are stored with `pushedAt` set because `pushNewMessage` pushes at once; the chat push preference and mute are honoured there.
- **DB**: `guard_message` (author, conversation and card frozen; no delete); `NOTIFY chat_message` on insert/update with ids only.
- **Realtime**: `src/lib/realtime.ts` keeps one LISTEN client per process on `chat_message` and `portal_lock`. `/api/chat/stream` (SSE) sends `message`, `read`, `locked` and `closed`; every heartbeat asks `stream-access.ts` again with fresh data (session row, role, ban, membership, lock). `chat-thread.tsx` falls back to reloading the latest page every 15 s, and closes the stream (and polling) while the tab is hidden (`components/visibility.ts`), catching up on return. Pushes resume up to a minute after hiding (`lastSeenAt`).
- **Composer**: a file that did not upload stays with its `File` and a retry (same upload id); send waits for it; camera and files are off without a connection.
- **Reads** (`repo.ts`): `myConversations` (search by project or client; ended projects only while unread), `unreadCounts` (`GET /api/chat/unread`, the badges of all three apps through `components/use-unread.ts`), `messagesPage` (`after` / `before` / `only` cursors; members, read state, mute, edit window; client DTO `toPortalMessage`; a client only learns "seen", never who), `conversationIdFor`.
- **Pure, client-safe**: `mentions.ts`, `cards.ts` (where a card opens per role), `rules.ts` (which buttons show).
- Client uploads are excluded from the gallery and publishing in `modules/media/gallery.ts`.
