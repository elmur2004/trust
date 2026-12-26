"use client";
import { useOpenOnParam } from "@/components/shells/use-open-on-param";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { SearchBox, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { createProjectAction } from "../actions";
import type { ProjectListItem } from "../dto";
import { ProjectStatusChip } from "./status";
import { PROJECT_STATUSES } from "../status";

type VersionOption = { versionId: string; label: string };
type ClientOption = { id: string; name: string; code: string };

export function ProjectsList({
  rows,
  canCreate,
  versions,
  clients,
  fromVersion,
}: {
  rows: ProjectListItem[];
  canCreate: boolean;
  versions: VersionOption[];
  clients: ClientOption[];
  /** Coming from an accepted estimate: open the dialog with it already chosen. */
  fromVersion?: string;
}) {
  const t = useTranslations("projects");
  const ts = useTranslations("projectStatus");
  const [open, setOpen] = useState(!!fromVersion);
  useOpenOnParam("new", () => canCreate && setOpen(true));
  return (
    <>
      <FilterBar
        search={<SearchBox placeholder={t("search")} />}
        action={
          canCreate ? (
            <Button onClick={() => setOpen(true)}>
              <Plus aria-hidden />
              {t("new")}
            </Button>
          ) : null
        }
      >
        <SelectFilter
          param="status"
          label={t("statusLabel")}
          allLabel={t("allStatuses")}
          options={PROJECT_STATUSES.map((s) => ({
            value: s,
            label: ts(s),
          }))}
        />
      </FilterBar>
      <Card className="overflow-clip p-0 md:p-0">
        {rows.length === 0 ? (
          <ListEmpty>
            <EmptyState title={t("empty")} body={t("emptyBody")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("name")}</Th>
                <Th>{t("client")}</Th>
                <Th>{t("region")}</Th>
                <Th>{t("statusLabel")}</Th>
                <Th>{t("plannedEndDate")}</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((p) => (
                <Tr key={p.id}>
                  <Td lead>
                    <RowLink href={`/projects/${p.id}`}>
                      {p.name}
                      <span className="block text-xs font-normal text-ink-500">
                        <bdi dir="ltr">{p.code}</bdi>
                      </span>
                    </RowLink>
                  </Td>
                  <Td label={t("client")}>{p.clientName}</Td>
                  <Td label={t("region")}>{p.regionName ?? "—"}</Td>
                  <Td side>
                    <ProjectStatusChip status={p.status} />
                  </Td>
                  <Td className="tabular" label={t("plannedEndDate")}>
                    <DateText value={p.plannedEndDate} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      {canCreate ? (
        <NewProjectDialog
          open={open}
          onOpenChange={setOpen}
          versions={versions}
          clients={clients}
          initialVersion={fromVersion ?? ""}
        />
      ) : null}
    </>
  );
}

function NewProjectDialog({
  open,
  onOpenChange,
  versions,
  clients,
  initialVersion,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  versions: VersionOption[];
  clients: ClientOption[];
  initialVersion: string;
}) {
  const t = useTranslations("projects");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [mode, setMode] = useState<"estimate" | "manual">(versions.length ? "estimate" : "manual");
  const [versionId, setVersionId] = useState(initialVersion);
  const [clientId, setClientId] = useState("");
  const [name, setName] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    run(
      () =>
        createProjectAction(
          mode === "estimate" ? { fromVersionId: versionId, name: name || null } : { clientId, name: name || null },
        ),
      (r) => {
        toast.success(t("created", { code: r.code }));
        onOpenChange(false);
        router.push(`/projects/${r.projectId}`);
      },
      { inline: true },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("newDialog.title")}</DialogTitle>
        <DialogDescription>{t("newDialog.description")}</DialogDescription>
        <form onSubmit={submit} className="mt-4 space-y-4">
          <fieldset className="flex gap-2">
            <legend className="sr-only">{t("newDialog.title")}</legend>
            {(["estimate", "manual"] as const).map((m) => (
              <label
                key={m}
                className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-sm has-[:checked]:border-ink-950 has-[:checked]:bg-ink-100 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold-500"
              >
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => setMode(m)}
                  className="sr-only"
                />
                {m === "estimate" ? t("newDialog.fromEstimate") : t("newDialog.manual")}
              </label>
            ))}
          </fieldset>
          {mode === "estimate" ? (
            <Field
              id="np-version"
              label={t("newDialog.version")}
              hint={versions.length ? undefined : t("newDialog.noVersions")}
            >
              <NativeSelect id="np-version" required value={versionId} onChange={(e) => setVersionId(e.target.value)}>
                <option value="">{t("newDialog.chooseVersion")}</option>
                {versions.map((v) => (
                  <option key={v.versionId} value={v.versionId}>
                    {v.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : (
            <Field id="np-client" label={t("client")} hint={t("newDialog.manualHint")}>
              <NativeSelect id="np-client" required value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">{t("newDialog.chooseClient")}</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <Field id="np-name" label={mode === "estimate" ? `${t("name")} (${tc("optional")})` : t("name")}>
            <Input
              id="np-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required={mode === "manual"}
              maxLength={200}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("newDialog.create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
