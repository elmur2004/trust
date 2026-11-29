# chat — الشات

Spec: `docs/modules/10-chat-media.md` (Chats); defaults `docs/plans/phase-7.md` (Q14–Q17).

- **Conversations**: two per project (CLIENT, INTERNAL), created with the project (`ensureConversations`) and never deleted.
- **Access** (`service.assertAccess`, by rule, not member rows):
  - clients: CLIENT chat of their own project only, and `assertPortalOpen` (423 while locked);
  - office roles: everything;
  - site engineers: their projects;
  - storekeepers: the internal chat of projects they are members of.
- Writes only in `service.ts`:
  - `sendMessage`: idempotent by clientMutationId; staff may attach their own site photos; mentions.
  - `markRead` / `markSeen`: `lastSeenAt` suppresses push for a minute.
  - `editMessage` / `deleteMessage`: author within `chat.editWindowMinutes`, or `chat.moderate`; delete leaves a tombstone.
  - `postCardInTx`: system cards inside the caller's transaction — photos_published, invoice_request, payment_received, change_order.
- **DB**: `guard_message` (author, conversation and card frozen; no delete); `NOTIFY chat_message` on insert/update with ids only.
- **Realtime**: `src/lib/realtime.ts` keeps one LISTEN client per process on `chat_message` and `portal_lock`. `/api/chat/stream` (SSE) re-checks access on each event and closes for a locked client; `chat-thread.tsx` falls back to polling `/api/chat/[id]/messages?after=` every 15 s.
- **Reads** (`repo.ts`): `myConversations` (unread counts), `messagesPage` (client DTO `toPortalMessage` for clients; staff extras for staff), `conversationIdFor`.
