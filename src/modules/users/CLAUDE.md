# users module

Office-managed accounts (no self sign-up). Spec: `docs/modules/01-auth-roles.md`.

- `core.ts` — tx helpers shared with `prisma/seed.ts` (no `server-only`): `insertUser`, `setCredentialPassword`, `revokeAllSessions`, `generateOneTimePassword`, `syntheticEmail`.
- `service.ts` — `createUser`, `changeRole`, `resetPassword`, `revokeSessions`, `setActive`, `changeOwnPassword`, `setOwnLocale`. Each write is one `db.$transaction` with an `AuditLog` row.
- Escalation (`canManageAccount` in `src/lib/auth/permissions.ts`): only OWNER manages OWNER/MANAGER/ACCOUNTANT; MANAGER manages SITE_ENGINEER/STOREKEEPER/DESIGNER/CLIENT; ACCOUNTANT manages CLIENT. Nobody manages their own account here. The last active OWNER cannot be demoted or deactivated. CLIENT accounts keep their role.
- Role change, password reset and deactivation delete all of the user's sessions in the same transaction (acceptance: "Changing a role revokes existing sessions").
- Users are written with Prisma directly (not Better Auth's admin API) so the audit row shares the transaction; the credential account mirrors Better Auth (`providerId: "credential"`, `accountId = user.id`, scrypt hash from `better-auth/crypto`).
- Usernames: Latin lowercase `^[a-z][a-z0-9_.]{2,31}$`. Phones: normalised `01XXXXXXXXX`, unique, usable as login identifier.
- Accounts without an email get `<username>@users.trust.invalid` (Better Auth requires a unique email).
- `updateUser`: name, username and phone, normalised and unique as at creation, same `canManageAccount` rules, audited
  (`user.update`); sessions are kept, and a synthetic email follows the username.
- `repo.ts`: `listUsers(ctx, { q })` matches Arabic spellings; `searchLinkableClients` backs the client picker.
- Language: `setLocaleAction` writes the cookie and `User.locale`; `syncLocaleAction` (after sign-in) sets the cookie
  from the account.
