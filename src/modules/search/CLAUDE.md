# search: global search (Ctrl/⌘+K) and the audit log

Spec: `docs/modules/11-dashboards-notifications-settings.md`. Defaults: `docs/plans/phase-9.md` (Q12, Q14).

## Search (`search/repo.ts`, `/api/search`, `src/components/shells/command-palette.tsx`)

- **Sources:** clients, projects, estimates and catalog items. Each source runs only when the user may list it
  (`can(ctx, "<x>.view", LIST)`), and projects go through `scopedProjectWhere(ctx)`, the same scoping as the list
  pages. Clients (the portal) get nothing. A hit carries a name, a code and a link only: never money or internal
  fields.
- **Arabic:** `arabicPattern` normalises the query (`normalizeArabic`), escapes regex metacharacters and turns
  ا/ه/ي/و into classes that accept أ/إ/آ/ٱ, ة, ى/ئ and ؤ. It is used with `~*` on names. Codes use `ILIKE` and catalog
  items use the trigram-indexed `searchKey`.
- **Limits:** queries shorter than 2 characters return nothing; at most 5 hits per source.
- **Palette:** Ctrl/⌘+K opens it; it is a combobox with arrows, Enter and Esc.

## Audit log (`src/modules/audit/repo.ts`, `/audit`)

- Needs `audit.view` (owner, manager).
- `listAudit` filters by action prefix (a group such as `payroll`), entity type, entity id, actor and a Cairo day
  range, and returns pages of `AUDIT_PAGE` = 50.
- `before` and `after` are selected only for the owner. Secrets are already redacted at write time
  (`src/lib/audit.ts`).
- `auditFacets` returns the action groups, entity types and actors seen in the log. Note: the users table is
  `"user"` (Better Auth `@@map`), not `"User"`.
- The DB keeps the log append-only (trigger `audit_log_append_only`), and in production the app role has no
  UPDATE/DELETE on it.
