# approvals: the generic engine and the inbox

Engine: `service.ts` (request, decide, cancel) with per-module handlers (`registry.ts`, `handlers.ts`; skill
`approval-flow`). A handler with `returnable: false` offers approve or reject only.

**Inbox** (`/approvals`, `repo.ts`):

- `?type=` picks a tab, `?project=` a site, `?page=` a page of 50. Tabs carry exact counts.
- `listInbox` returns only what this user can decide now, oldest first, with hours waited, site and photos (the
  request's `data.photoAssetId` and the movement's photos).
- Every card says what each button does (`approvals.effects.<TYPE>.<approve|return|reject>` in the messages): a new
  subject type needs those three lines.
- Suggested photos, unanswered change orders and new phones are not engine requests: their tabs list them and link to
  the screen that decides (`otherCounts`, `suggestedPhotos`, `changeOrdersWaiting`, `devicesWaiting`).
- The dashboards count from these functions, so a board and its list agree.
