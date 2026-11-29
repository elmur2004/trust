"use client";
import { Check, Copy, KeyRound, LogOut, MoreHorizontal, Power, ShieldCheck, UserPlus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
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
  setActiveAction,
} from "../actions";
import type { UserRow } from "../dto";

type Dlg =
  | { kind: "create" }
  | { kind: "role"; user: UserRow }
  | { kind: "deactivate"; user: UserRow }
  | { kind: "activate"; user: UserRow }
  | { kind: "otp"; user: { name: string }; password: string }
  | null;

type Failure = Extract<ActionResult<unknown>, { ok: false }>;

export function UsersScreen({
  users,
  clients,
  meId,
  manageableRoles,
  canRevoke,
}: {
  users: UserRow[];
  clients: { id: string; name: string; code: string }[];
  meId: string;
  manageableRoles: Role[];
  canRevoke: boolean;
}) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  const locale = useLocale();
  const [dlg, setDlgState] = useState<Dlg>(null);
  const [dlgError, setDlgError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dt = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });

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
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setDlg({ kind: "create" })}>
          <UserPlus aria-hidden />
          {t("create")}
        </Button>
      </div>

      <Card className="overflow-hidden p-0 md:p-0">
        {users.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("title")}</caption>
              <thead className="bg-ink-100 text-ink-500">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t("name")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("username")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("phone")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("role")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("status")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("lastLogin")}</th>
                  <th className="px-4 py-3 text-end font-medium">
                    <span className="sr-only">{t("actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-surface-2" data-testid={`user-row-${u.username}`}>
                    <td className="px-4 py-3 text-ink-900">
                      {u.name}
                      {u.id === meId ? <span className="ms-2 text-xs text-gold-700">({t("you")})</span> : null}
                      {u.clientName ? <span className="block text-xs text-ink-500">{u.clientName}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-ink-700">
                      <bdi>{u.username}</bdi>
                    </td>
                    <td className="px-4 py-3 text-ink-700 tabular">{u.phone ? <bdi>{u.phone}</bdi> : "—"}</td>
                    <td className="px-4 py-3">{tRoot(`roles.${u.role}`)}</td>
                    <td className="px-4 py-3">
                      <StatusChip tone={u.active ? "success" : "neutral"}>
                        {u.active ? t("active") : t("inactive")}
                      </StatusChip>
                    </td>
                    <td className="px-4 py-3 text-ink-500 tabular">
                      {u.lastLoginAt ? dt.format(new Date(u.lastLoginAt)) : t("never")}
                    </td>
                    <td className="px-4 py-3 text-end">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)}>
        {dlg?.kind === "create" ? (
          <CreateUserDialog
            roles={manageableRoles}
            clients={clients}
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

function CreateUserDialog({
  roles,
  clients,
  pending,
  error,
  onSubmit,
}: {
  roles: Role[];
  clients: { id: string; name: string; code: string }[];
  pending: boolean;
  error: string | null;
  onSubmit: (input: { name: string; username: string; phone: string; role: Role; clientId?: string }) => void;
}) {
  const t = useTranslations("users");
  const tRoot = useTranslations();
  const [role, setRole] = useState<Role>(roles.find((r) => r === "SITE_ENGINEER") ?? roles[0]!);
  return (
    <DialogContent closeLabel={tRoot("common.close")}>
      <DialogTitle>{t("create")}</DialogTitle>
      <DialogDescription>{t("subtitle")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          onSubmit({
            name: String(f.get("name") ?? ""),
            username: String(f.get("username") ?? ""),
            phone: String(f.get("phone") ?? ""),
            role,
            clientId: role === "CLIENT" ? String(f.get("clientId") ?? "") || undefined : undefined,
          });
        }}
      >
        <Field id="name" label={t("name")}>
          <Input id="name" name="name" required minLength={2} maxLength={80} />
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
          />
        </Field>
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
            <NativeSelect id="clientId" name="clientId" required>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.code}
                </option>
              ))}
            </NativeSelect>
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
