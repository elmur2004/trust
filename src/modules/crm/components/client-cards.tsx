"use client";
/** Cards and tabs of the client's page: details, portal account, projects, money and files. */
import { Download, FileText, KeyRound, Copy, Check, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useConfirm } from "@/components/trust/confirm";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { FileUpload } from "@/components/trust/file-upload";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { createUserAction } from "@/modules/users/actions";
import { hideClientFileAction } from "../actions";
import type { ClientProfile } from "../repo";

export function DetailsCard({ c }: { c: ClientProfile["client"] }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const tel = (v: string) => (
    <a href={`tel:${v}`} className="tap-area underline decoration-ink-300 underline-offset-4">
      <bdi dir="ltr">{v}</bdi>
    </a>
  );
  const rows: [string, React.ReactNode][] = [
    [t("fields.phone"), tel(c.phone)],
    [t("fields.phone2"), c.phone2 ? tel(c.phone2) : null],
    [
      t("fields.email"),
      c.email ? (
        <a href={`mailto:${c.email}`} className="tap-area underline decoration-ink-300 underline-offset-4">
          <bdi dir="ltr">{c.email}</bdi>
        </a>
      ) : null,
    ],
    [t("fields.address"), c.address],
    [t("fields.region"), c.region?.nameAr],
    [t("fields.source"), c.source ? t(`sources.${c.source}`) : null],
    [t("fields.owner"), c.owner?.name],
    [tc("notes"), c.notes ? <span className="whitespace-pre-line">{c.notes}</span> : null],
  ];
  if (c.stage === "LOST" && c.lostReasonCode)
    rows.push([
      t("lostReason"),
      <span key="lost" className="text-danger-600">
        {t(`lostReasons.${c.lostReasonCode}`)}
        {c.lostReason ? <span className="block whitespace-pre-line text-ink-700">{c.lostReason}</span> : null}
      </span>,
    ]);
  return (
    <Card aria-label={t("details")}>
      <h2 className="mb-3 font-display text-base text-ink-900">{t("details")}</h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="min-w-0 text-sm">
              <dt className="text-ink-500">{k}</dt>
              <dd className="break-words text-ink-900">{v}</dd>
            </div>
          ))}
      </dl>
    </Card>
  );
}

export function PortalCard({
  p,
  canCreate,
}: {
  p: Pick<ClientProfile, "portal"> & { client: ClientProfile["client"] };
  canCreate: boolean;
}) {
  const t = useTranslations("crm.portal");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <Card>
      <h2 className="mb-3 font-display text-base text-ink-900">{t("title")}</h2>
      {p.portal ? (
        <div className="space-y-1 text-sm">
          <StatusChip tone={p.portal.active ? "success" : "neutral"}>
            {p.portal.active ? t("has") : t("stopped")}
          </StatusChip>
          <p className="text-ink-700">
            {t("since")} <DateText value={p.portal.since} />
          </p>
          <p className="text-ink-700">
            {t("username")}: <bdi dir="ltr">{p.portal.username}</bdi>
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-700">{t("none")}</p>
          {canCreate ? (
            <Button variant="secondary" onClick={() => setOpen(true)}>
              <KeyRound aria-hidden />
              {t("create")}
            </Button>
          ) : null}
        </div>
      )}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (o) return;
          setOpen(false);
          router.refresh();
        }}
      >
        {open ? <AccountForm client={p.client} /> : null}
      </Dialog>
    </Card>
  );
}

/** The same account the users screen creates, with the client already chosen. */
function AccountForm({ client }: { client: ClientProfile["client"] }) {
  const t = useTranslations("crm.portal");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <DialogContent
      closeLabel={tc("close")}
      // the password is shown once: a stray tap must not lose it
      onInteractOutside={(e) => password && e.preventDefault()}
    >
      <DialogTitle>{password ? t("passwordTitle") : t("create")}</DialogTitle>
      <DialogDescription>{password ? t("passwordHint") : client.name}</DialogDescription>
      {password ? (
        <div className="mt-6 flex items-center gap-2 rounded-panel bg-surface-2 p-4 ring-1 ring-ink-200">
          <code data-testid="one-time-password" dir="ltr" className="flex-1 font-mono text-lg text-ink-900">
            {password}
          </code>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void navigator.clipboard?.writeText(password).then(() => setCopied(true))}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? t("copied") : t("copy")}
          </Button>
        </div>
      ) : (
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run(
              () =>
                createUserAction({
                  name: String(f.get("name")),
                  username: String(f.get("username")),
                  phone: String(f.get("phone")),
                  role: "CLIENT",
                  clientId: client.id,
                }),
              (r) => setPassword(r.oneTimePassword),
              { inline: true },
            );
          }}
        >
          <Field id="pa-name" label={t("name")}>
            <Input id="pa-name" name="name" required minLength={2} maxLength={80} defaultValue={client.name} />
          </Field>
          <Field id="pa-user" label={t("username")} hint={t("usernameHint")}>
            <Input
              id="pa-user"
              name="username"
              required
              dir="ltr"
              className="text-start"
              autoCapitalize="none"
              spellCheck={false}
              defaultValue={`c${client.phone.replace(/\D/g, "")}`}
            />
          </Field>
          <Field id="pa-phone" label={t("phone")}>
            <Input
              id="pa-phone"
              name="phone"
              inputMode="tel"
              dir="ltr"
              className="text-start"
              defaultValue={client.phone}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end">
            <Button type="submit" loading={pending}>
              {t("create")}
            </Button>
          </div>
        </form>
      )}
    </DialogContent>
  );
}

export function ProjectsTab({ projects }: { projects: ClientProfile["projects"] }) {
  const t = useTranslations("crm");
  const tp = useTranslations("projectStatus");
  const tc = useTranslations("common");
  return (
    <Card className="overflow-clip p-0 md:p-0">
      {projects.length === 0 ? (
        <EmptyState title={t("noProjects")} />
      ) : (
        <Table stack caption={t("tabs.projects")}>
          <THead>
            <tr>
              <Th>{tc("name")}</Th>
              <Th>{tc("status")}</Th>
              <Th>{t("projectStart")}</Th>
            </tr>
          </THead>
          <TBody>
            {projects.map((p) => (
              <Tr key={p.id}>
                <Td lead>
                  <RowLink href={`/projects/${p.id}`}>{p.name}</RowLink>
                  <span className="block text-xs text-ink-500">
                    <bdi dir="ltr">{p.code}</bdi>
                  </span>
                </Td>
                <Td side>
                  <StatusChip tone={p.status === "ACTIVE" ? "success" : "neutral"}>{tp(p.status)}</StatusChip>
                </Td>
                <Td label={t("projectStart")}>{p.startDate ? <DateText value={p.startDate} /> : "—"}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

export function PaymentsTab({ p }: { p: ClientProfile }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  return (
    <div className="space-y-4">
      {p.totals ? (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(["invoiced", "paid", "open"] as const).map((k) => (
            <Card key={k} className="p-3 md:p-4">
              <dt className="text-sm text-ink-500">{t(`totals.${k}`)}</dt>
              <dd className="font-display text-lg text-ink-900" data-testid={`total-${k}`}>
                <MoneyText value={p.totals![k]} />
              </dd>
            </Card>
          ))}
        </dl>
      ) : null}
      <Card className="overflow-clip p-0 md:p-0">
        {p.invoices.length === 0 ? (
          <EmptyState title={t("noInvoices")} />
        ) : (
          <Table stack caption={t("invoices")}>
            <THead>
              <tr>
                <Th>{t("invoices")}</Th>
                <Th>{tc("status")}</Th>
                <Th numeric>{tc("total")}</Th>
                <Th numeric>{t("totals.paid")}</Th>
              </tr>
            </THead>
            <TBody>
              {p.invoices.map((i) => (
                <Tr key={i.id}>
                  <Td lead>
                    <RowLink href={`/finance/invoices/${i.id}`}>
                      <bdi>{i.number ?? t("draftInvoice")}</bdi>
                    </RowLink>
                  </Td>
                  <Td side>
                    <StatusChip tone={i.status === "PAID" ? "success" : i.status === "DRAFT" ? "neutral" : "warning"}>
                      {t(`invoiceStatus.${i.status}`)}
                    </StatusChip>
                  </Td>
                  <Td numeric label={tc("total")}>
                    <MoneyText value={i.total} />
                  </Td>
                  <Td numeric label={t("totals.paid")}>
                    <MoneyText value={i.paidAmount} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Card className="overflow-clip p-0 md:p-0">
        {!p.payments?.length ? (
          <EmptyState title={t("noPayments")} />
        ) : (
          <Table stack caption={t("payments")}>
            <THead>
              <tr>
                <Th>{t("payments")}</Th>
                <Th>{t("paymentMethod")}</Th>
                <Th numeric>{tc("total")}</Th>
                <Th numeric>{t("credit")}</Th>
              </tr>
            </THead>
            <TBody>
              {p.payments.map((x) => (
                <Tr key={x.id}>
                  <Td lead>
                    <DateText value={x.receivedAt} />
                    {x.voided ? (
                      <span className="block">
                        <StatusChip tone="danger">{t("paymentVoided")}</StatusChip>
                        <span className="block text-xs text-ink-500">{x.voidReason}</span>
                      </span>
                    ) : (
                      <span className="block text-xs text-ink-500">{x.invoices.map((i) => i.number).join("، ")}</span>
                    )}
                  </Td>
                  <Td label={t("paymentMethod")}>{t(`paymentMethods.${x.method}`)}</Td>
                  <Td numeric label={tc("total")}>
                    <MoneyText value={x.amount} />
                  </Td>
                  <Td numeric label={t("credit")}>
                    <MoneyText value={x.credit} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export function FilesTab({
  clientId,
  files,
  canManage,
}: {
  clientId: string;
  files: ClientProfile["files"];
  canManage: boolean;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const remove = async (mediaId: string, name: string) => {
    const ok = await ask({
      title: t("removeFileTitle", { name }),
      body: t("removeFileBody"),
      action: t("removeFile"),
      danger: true,
    });
    if (ok)
      run(
        () => hideClientFileAction({ mediaId }),
        () => router.refresh(),
      );
  };
  return (
    <div className="space-y-4">
      {confirmDialog}
      {canManage ? (
        <Card>
          {/* a file is on the client's card as soon as it is uploaded */}
          <FileUpload
            label={t("addFiles")}
            hint={t("filesHint")}
            kind="DOCUMENT"
            target={{ clientId }}
            documents
            max={10}
            value={[]}
            onChange={() => router.refresh()}
          />
        </Card>
      ) : null}
      <Card className="overflow-clip p-0 md:p-0">
        {files.length === 0 ? (
          <EmptyState title={t("noFiles")} />
        ) : (
          <Table stack caption={t("tabs.files")}>
            <THead>
              <tr>
                <Th>{tc("name")}</Th>
                <Th>{tc("date")}</Th>
                <Th>{t("addedBy")}</Th>
                <Th>
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {files.map((f) => {
                const name = f.name ?? (f.image ? t("photo") : t("file"));
                return (
                  <Tr key={f.id}>
                    <Td lead>
                      <Link
                        href={`/api/media/${f.id}`}
                        prefetch={false}
                        target="_blank"
                        className="tap-area inline-flex items-center gap-2 text-ink-900 underline decoration-ink-300 underline-offset-4"
                      >
                        {f.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- authenticated media route
                          <img src={`/api/media/${f.id}?thumb=1`} alt="" className="size-10 rounded-lg object-cover" />
                        ) : (
                          <FileText aria-hidden className="size-4 shrink-0 text-ink-500" />
                        )}
                        <bdi className="break-all">{name}</bdi>
                      </Link>
                    </Td>
                    <Td label={tc("date")}>
                      <DateText value={f.at} time />
                    </Td>
                    <Td label={t("addedBy")}>{f.byName ?? "—"}</Td>
                    <Td corner className="text-end">
                      <Button asChild variant="ghost" size="icon-sm">
                        <a href={`/api/media/${f.id}`} download={name} aria-label={`${t("download")} — ${name}`}>
                          <Download aria-hidden />
                        </a>
                      </Button>
                      {canManage && !f.receipt ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="ms-2"
                          disabled={pending}
                          aria-label={`${t("removeFile")} — ${name}`}
                          onClick={() => void remove(f.id, name)}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      ) : null}
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
