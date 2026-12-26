"use client";
import { Check, Copy, KeyRound, LogOut, MoreHorizontal, Pencil, Power, ShieldCheck, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { FilterBar, ListEmpty, SearchBox } from "@/components/trust/url-filters";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import type { ActionResult } from "@/lib/actions/define-action";
import type { Role } from "@/lib/auth/permissions";
import {
  changeRoleAction,
  createUserAction,
  resetPasswordAction,
  revokeSessionsAction,
  searchClientsAction,
  setActiveAction,
  updateUserAction,
} from "../actions";
import type { UserRow } from "../dto";

type Dlg =
  | { kind: "create" }
  | { kind: "edit"; user: UserRow }
  | { kind: "role"; user: UserRow }
  | { kind: "deactivate"; user: UserRow }
  | { kind: "activate"; user: UserRow }
  | { kind: "otp"; user: { name: string }; password: string }
  | null;

type Failure = Extract<ActionResult<unknown>, { ok: false }>;

export function UsersScreen({
  users,
  meId,
  manageableRoles,
  canRevoke,
}: {
  users: UserRow[];
  meId: string;
  manageableRoles: Role[];
  canRevoke: boolean;
}) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  const [dlg, setDlgState] = useState<Dlg>(null);
  const [dlgError, setDlgError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const setDlg = (d: Dlg) => {
    setDlgError(null);
    setDlgState(d);
  };

  const errorText = (r: Failure) => {
    const fieldCode = Array.isArray(r.details)
      ? (r.details as { message?: string }[]).map((d) => d.message).find((m) => m && tRoot.has(`errors.${m}`))
      : undefined;
    const code = fieldCode ?? r.code;
    return tRoot.has(`errors.${code}`) ? tRoot(`errors.${code}`) : tRoot("errors.INTERNAL");
  };

  /** Runs an action; errors show inline when a dialog is open (design §7), else as a toast. */
  const run = <R,>(fn: () => Promise<ActionResult<R>>, onOk: (data: R) => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) onOk(r.data);
      else if (dlg) setDlgError(errorText(r));
      else toast.error(errorText(r));
    });

  const manageable = (u: UserRow) => u.id !== meId && manageableRoles.includes(u.role);

  return (
    <>
      <FilterBar
        search={<SearchBox placeholder={t("search")} />}
        action={
          <Button onClick={() => setDlg({ kind: "create" })}>
            <UserPlus aria-hidden />
            {t("create")}
          </Button>
        }
      />

      <Card className="overflow-clip p-0 md:p-0">
        {users.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("empty")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("name")}</Th>
                <Th>{t("username")}</Th>
                <Th>{t("phone")}</Th>
                <Th>{t("role")}</Th>
                <Th>{t("status")}</Th>
                <Th>{t("lastLogin")}</Th>
                <Th>
                  <span className="sr-only">{t("actions")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {users.map((u) => (
                <Tr key={u.id} data-testid={`user-row-${u.username}`}>
                  <Td lead className="font-medium text-ink-900">
                    {u.name}
                    {u.id === meId ? (
                      <span className="ms-2 text-xs font-normal text-gold-700">({t("you")})</span>
                    ) : null}
                    {u.clientName ? (
                      <span className="block text-xs font-normal text-ink-500">{u.clientName}</span>
                    ) : null}
                  </Td>
                  <Td className="text-ink-700" label={t("username")}>
                    <bdi>{u.username}</bdi>
                  </Td>
                  <Td className="text-ink-700 tabular" label={t("phone")}>
                    {u.phone ? <bdi>{u.phone}</bdi> : "—"}
                  </Td>
                  <Td label={t("role")}>{tRoot(`roles.${u.role}`)}</Td>
                  <Td label={t("status")}>
                    <StatusChip tone={u.active ? "success" : "neutral"}>
                      {u.active ? t("active") : t("inactive")}
                    </StatusChip>
                  </Td>
                  <Td full className="text-ink-500" label={t("lastLogin")}>
                    {u.lastLoginAt ? <DateText value={u.lastLoginAt} time /> : t("never")}
                  </Td>
                  <Td corner className="text-end">
                    {manageable(u) ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`${t("actions")} — ${u.name}`}
                            disabled={pending}
                          >
                            <MoreHorizontal aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setDlg({ kind: "edit", user: u })}>
                            <Pencil aria-hidden />
                            {t("edit")}
                          </DropdownMenuItem>
                          {u.role !== "CLIENT" ? (
                            <DropdownMenuItem onSelect={() => setDlg({ kind: "role", user: u })}>
                              <ShieldCheck aria-hidden />
                              {t("changeRole")}
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuItem
                            onSelect={() =>
                              run(
                                () => resetPasswordAction({ userId: u.id }),
                                (d) => setDlg({ kind: "otp", user: u, password: d.oneTimePassword }),
                              )
                            }
                          >
                            <KeyRound aria-hidden />
                            {t("resetPassword")}
                          </DropdownMenuItem>
                          {canRevoke ? (
                            <DropdownMenuItem
                              onSelect={() =>
                                run(
                                  () => revokeSessionsAction({ userId: u.id }),
                                  () => toast.success(t("sessionsRevoked")),
                                )
                              }
                            >
                              <LogOut aria-hidden className="rtl:-scale-x-100" />
                              {t("revokeSessions")}
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          {u.active ? (
                            <DropdownMenuItem
                              className="text-danger-600"
                              onSelect={() => setDlg({ kind: "deactivate", user: u })}
                            >
                              <Power aria-hidden />
                              {t("deactivate")}
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => setDlg({ kind: "activate", user: u })}>
                              <Power aria-hidden />
                              {t("activate")}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg?.kind === "create" ? (
          <CreateUserDialog
            roles={manageableRoles}
            pending={pending}
            error={dlgError}
            onSubmit={(input) =>
              run(
                () => createUserAction(input),
                (d) => {
                  toast.success(t("created"));
                  setDlg({ kind: "otp", user: { name: input.name }, password: d.oneTimePassword });
                },
              )
            }
          />
        ) : null}
        {dlg?.kind === "edit" ? (
          <EditUserDialog
            user={dlg.user}
            pending={pending}
            error={dlgError}
            onSubmit={(input) =>
              run(
                () => updateUserAction({ userId: dlg.user.id, ...input }),
                () => {
                  toast.success(t("updated"));
                  setDlg(null);
                },
              )
            }
          />
        ) : null}
        {dlg?.kind === "role" ? (
          <ReasonDialog
            title={`${t("changeRole")} — ${dlg.user.name}`}
            pending={pending}
            error={dlgError}
            roles={manageableRoles.filter((r) => r !== "CLIENT" && r !== dlg.user.role)}
            onSubmit={({ reason, role }) =>
              run(
                () => changeRoleAction({ userId: dlg.user.id, role: role!, reason }),
                () => {
                  toast.success(t("roleChanged"));
                  setDlg(null);
                },
              )
            }
          />
        ) : null}
        {dlg?.kind === "deactivate" || dlg?.kind === "activate" ? (
          <ReasonDialog
            title={`${dlg.kind === "deactivate" ? t("deactivate") : t("activate")} — ${dlg.user.name}`}
            pending={pending}
            error={dlgError}
            danger={dlg.kind === "deactivate"}
            onSubmit={({ reason }) =>
              run(
                () => setActiveAction({ userId: dlg.user.id, active: dlg.kind === "activate", reason }),
                () => {
                  toast.success(dlg.kind === "activate" ? t("activated") : t("deactivated"));
                  setDlg(null);
                },
              )
            }
          />
        ) : null}
        {dlg?.kind === "otp" ? <OtpDialog name={dlg.user.name} password={dlg.password} /> : null}
      </Dialog>
    </>
  );
}

function InlineError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-control bg-danger-50 px-4 py-3 text-sm text-danger-600">
      {error}
    </p>
  ) : null;
}

/** Name, username and phone, filled for an edit; the same fields create a new account. */
function IdentityFields({ user }: { user?: UserRow }) {
  const t = useTranslations("users");
  return (
    <>
      <Field id="name" label={t("name")}>
        <Input id="name" name="name" required minLength={2} maxLength={80} defaultValue={user?.name} />
      </Field>
      <Field id="username" label={t("username")} hint={t("usernameHint")}>
        <Input
          id="username"
          name="username"
          required
          dir="ltr"
          className="text-start"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="username-hint"
          defaultValue={user?.username ?? ""}
        />
      </Field>
      <Field id="phone" label={t("phone")} hint={t("phoneHint")}>
        <Input
          id="phone"
          name="phone"
          inputMode="tel"
          dir="ltr"
          className="text-start"
          aria-describedby="phone-hint"
          defaultValue={user?.phone ?? ""}
        />
      </Field>
    </>
  );
}

const identityOf = (f: FormData) => ({
  name: String(f.get("name") ?? ""),
  username: String(f.get("username") ?? ""),
  phone: String(f.get("phone") ?? ""),
});

function EditUserDialog({
  user,
  pending,
  error,
  onSubmit,
}: {
  user: UserRow;
  pending: boolean;
  error: string | null;
  onSubmit: (input: { name: string; username: string; phone: string }) => void;
}) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  return (
    <DialogContent closeLabel={tRoot("common.close")}>
      <DialogTitle>
        {t("edit")} — {user.name}
      </DialogTitle>
      <DialogDescription>{t("editHint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(identityOf(new FormData(e.currentTarget)));
        }}
      >
        <IdentityFields user={user} />
        <InlineError error={error} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="submit" loading={pending}>
            {t("save")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function CreateUserDialog({
  roles,
  pending,
  error,
  onSubmit,
}: {
  roles: Role[];
  pending: boolean;
  error: string | null;
  onSubmit: (input: { name: string; username: string; phone: string; role: Role; clientId?: string }) => void;
}) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  const [role, setRole] = useState<Role>(roles.find((r) => r === "SITE_ENGINEER") ?? roles[0]!);
  const [client, setClient] = useState<ComboOption | null>(null);
  const searchClients = useCallback(async (q: string) => {
    const r = await searchClientsAction({ q });
    return r.ok ? r.data : [];
  }, []);
  return (
    <DialogContent closeLabel={tRoot("common.close")}>
      <DialogTitle>{t("create")}</DialogTitle>
      <DialogDescription>{t("subtitle")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({ ...identityOf(f), role, clientId: role === "CLIENT" ? client?.id : undefined });
        }}
      >
        <IdentityFields />
        <Field id="role" label={t("role")}>
          <NativeSelect id="role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {tRoot(`roles.${r}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {role === "CLIENT" ? (
          <Field id="clientId" label={tRoot("roles.CLIENT")}>
            <Combobox
              id="clientId"
              value={client}
              onChange={setClient}
              search={searchClients}
              placeholder={t("clientSearch")}
              emptyText={tRoot("common.noResults")}
              loadingText={tRoot("common.searching")}
              clearLabel={tRoot("common.clear")}
            />
          </Field>
        ) : null}
        <InlineError error={error} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="submit" loading={pending}>
            {t("create")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function ReasonDialog({
  title,
  roles,
  danger,
  pending,
  error,
  onSubmit,
}: {
  title: string;
  roles?: Role[];
  danger?: boolean;
  pending: boolean;
  error: string | null;
  onSubmit: (v: { reason: string; role?: Role }) => void;
}) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  return (
    <DialogContent closeLabel={tRoot("common.close")}>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{t("reasonHint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            reason: String(f.get("reason") ?? ""),
            role: roles ? (String(f.get("role")) as Role) : undefined,
          });
        }}
      >
        {roles ? (
          <Field id="newRole" label={t("newRole")}>
            <NativeSelect id="newRole" name="role" required>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {tRoot(`roles.${r}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
        <Field id="reason" label={t("reason")}>
          <Textarea id="reason" name="reason" required minLength={3} maxLength={500} />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="submit" variant={danger ? "danger" : "primary"} loading={pending}>
            {t("confirm")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

/** Shown once: cannot be dismissed by Escape or an outside click, only by the explicit button. */
function OtpDialog({ name, password }: { name: string; password: string }) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  const [copied, setCopied] = useState(false);
  return (
    <DialogContent
      closeLabel={tRoot("common.close")}
      onEscapeKeyDown={(e) => e.preventDefault()}
      onInteractOutside={(e) => e.preventDefault()}
    >
      <DialogTitle>
        {t("oneTimePassword")} — {name}
      </DialogTitle>
      <DialogDescription>{t("oneTimePasswordHint")}</DialogDescription>
      <div className="mt-6 flex items-center gap-2 rounded-panel bg-surface-2 p-4 ring-1 ring-ink-200">
        <code
          data-testid="one-time-password"
          className="flex-1 font-mono text-lg tracking-wider text-ink-900"
          dir="ltr"
        >
          {password}
        </code>
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(password);
              setCopied(true);
            } catch {
              toast.error(t("otpCopyFailed"));
            }
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>
      <div className="mt-6 flex justify-end">
        <DialogClose asChild>
          <Button>{t("otpDone")}</Button>
        </DialogClose>
      </div>
    </DialogContent>
  );
}
