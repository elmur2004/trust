# notifications: the bell, preferences and push

Spec: `docs/modules/11-dashboards-notifications-settings.md` (Notifications). Defaults: `docs/plans/phase-9.md`
(Q7–Q9).

- **Writing.** Modules call `service.ts` (`notifyUsers` / `notifyRoles`) inside their own transaction, which inserts a
  `Notification` row. Push is never sent inline.
- **Groups** (`events.ts`): `groupOf(type)` maps by the type's prefix (`approval.*` → approvals, `ping.*` →
  attendance …). Unknown types map to `other`. `approvals` and `attendance` are mandatory (`MANDATORY_GROUPS`). Add a
  prefix to `PREFIX` when you add a new type family.
- **Preferences** (`inbox.ts`) are stored per user and group (`NotificationPreference.type` holds the group).
  `setPreference` refuses to turn a mandatory group off (422 `NOTIFICATION_MANDATORY`).
- **The bell:**
  - `myNotifications` returns the user's own rows, minus groups muted in-app;
  - `markRead` updates only rows of `ctx.userId` (ids from other users are ignored);
  - the API is `/api/notifications` (GET list, POST mark read) and `/api/notifications/preferences`;
  - the UI is `src/components/shells/notification-bell.tsx` (polls every 60 s and on focus) and
    `notification-prefs.tsx`;
  - the pages are `/notifications` and `/field/notifications`.
- **URLs:** a notification URL opens only when it is a relative path of this app (`safeNotificationUrl`).
- **Push:** the worker `notifications.push` runs every minute. `pushPending` claims unsent rows of the last 6 h
  (`UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`, so two workers never send twice), skips groups with push
  off, and sends through `src/lib/push/index.ts` (VAPID keys in env; without keys nothing is sent).
- **Retention:** `notifications.prune` runs daily at 03:30. Read rows go after 180 days, disabled subscriptions after
  30 days.
- **Roles and defaults:** `groupsFor(role)` lists only the groups a role can receive. A person's choice wins, then the
  setting `notifications.defaults`, then on. Add a group to `ROLE_GROUPS` when a role starts receiving it.
- **Channels** (`channels.ts`): `deliver()` sends through every `NotificationChannel`; WhatsApp is a no-op until a
  provider is chosen, and nothing on screen mentions it.
