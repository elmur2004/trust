"use client";
import { useOpenOnParam } from "@/components/shells/use-open-on-param";
import { FilePlus2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { RowLink, Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, FilterBar, ListEmpty } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { createEstimateAction, estimateOptionsAction } from "../actions";
import type { CopyOption, EstimateListRow } from "../repo";
import { ClientPicker } from "./client-picker";
import { EstimateStatusChip } from "./status";

type L = { id: string; nameAr: string };

export function EstimatesList({
  page,
  pageNo,
  regions,
  templates,
  canEdit,
  canCreateClient,
  openNew,
}: {
  page: { rows: EstimateListRow[]; total: number; pageSize: number };
  pageNo: number;
  regions: L[];
  templates: { id: string; title: string }[];
  canEdit: boolean;
  canCreateClient: boolean;
  openNew?: { templateId?: string; client?: ComboOption; copy?: CopyOption };
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(!!openNew);
  useOpenOnParam("new", () => canEdit && setOpen(true));
  return (
    <>
      <FilterBar
        search={<SearchBox placeholder={t("list.search")} />}
        action={
          canEdit ? (
            <Button onClick={() => setOpen(true)}>
              <FilePlus2 aria-hidden />
              {t("new.title")}
            </Button>
          ) : null
        }
      >
        <SelectFilter
          param="status"
          label={t("list.status")}
          allLabel={t("list.allStatuses")}
          options={(
            ["DRAFT", "IN_REVIEW", "APPROVED_INTERNAL", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"] as const
          ).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
        <Button variant="secondary" asChild>
          <Link href="/estimates/templates">{t("templates.title")}</Link>
        </Button>
      </FilterBar>
      <Card className="overflow-clip p-0 md:p-0">
        {page.rows.length === 0 ? (
          <ListEmpty ignore={["new", "template", "client", "copy"]}>
            <EmptyState title={t("list.empty")} body={t("list.emptyBody")} />
          </ListEmpty>
        ) : (
          <Table stack caption={t("list.title")}>
            <THead>
              <tr>
                <Th>{t("list.titleCol")}</Th>
                <Th>{t("list.client")}</Th>
                <Th>{t("list.status")}</Th>
                <Th numeric>{t("list.total")}</Th>
                <Th>{t("list.updated")}</Th>
              </tr>
            </THead>
            <TBody>
              {page.rows.map((r) => (
                <Tr key={r.id} data-testid={`estimate-row-${r.number}`}>
                  <Td lead>
                    <RowLink href={`/estimates/${r.id}/v/${r.versionNo}`}>
                      {r.title}
                      <span className="block text-xs font-normal text-ink-500">
                        <bdi dir="ltr">
                          {r.number} · v{r.versionNo}
                        </bdi>
                      </span>
                    </RowLink>
                  </Td>
                  <Td label={t("list.client")}>
                    {r.clientName ?? "—"}
                    <span className="block text-xs text-ink-500">{r.regionName}</span>
                  </Td>
                  <Td side>
                    <EstimateStatusChip status={r.status} />
                  </Td>
                  <Td numeric label={t("list.total")}>
                    <MoneyText value={r.grandTotal} />
                  </Td>
                  <Td className="text-ink-500 tabular" label={t("list.updated")}>
                    <DateText value={r.updatedAt} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <Pager
          page={pageNo}
          total={page.total}
          pageSize={page.pageSize}
          labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
        />
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        {open ? (
          <NewEstimateDialog
            regions={regions}
            templates={templates}
            initialTemplateId={openNew?.templateId}
            initialClient={openNew?.client}
            initialCopy={openNew?.copy}
            canCreateClient={canCreateClient}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function NewEstimateDialog({
  regions,
  templates,
  initialTemplateId,
  initialClient,
  initialCopy,
  canCreateClient,
}: {
  regions: L[];
  templates: { id: string; title: string }[];
  initialTemplateId?: string;
  initialClient?: ComboOption;
  initialCopy?: CopyOption;
  canCreateClient: boolean;
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [client, setClient] = useState<ComboOption | null>(initialClient ?? null);
  const [blocked, setBlocked] = useState(false);
  // "blank", "copy" or a template's id
  const [from, setFrom] = useState(initialCopy ? "copy" : (initialTemplateId ?? "blank"));
  const [source, setSource] = useState<CopyOption | null>(initialCopy ?? null);
  const copyTitle = (title: string) => t("new.copyTitle", { title }).slice(0, 200);
  const [title, setTitle] = useState(initialCopy ? copyTitle(initialCopy.title) : "");
  const [regionId, setRegionId] = useState(
    // the copied estimate's region may have been archived since: the list has only active ones
    (regions.find((r) => r.id === initialCopy?.regionId) ?? regions[0])?.id ?? "",
  );
  const [area, setArea] = useState(initialCopy?.areaM2 ?? "");
  const searchEstimates = useCallback(async (q: string) => {
    const r = await estimateOptionsAction({ q });
    return r.ok ? r.data : [];
  }, []);
  // picking the estimate to copy brings its title, region and area along (all still editable)
  const pickSource = (e: CopyOption | null) => {
    setSource(e);
    if (!e) return;
    if (!title.trim()) setTitle(copyTitle(e.title));
    if (regions.some((r) => r.id === e.regionId)) setRegionId(e.regionId);
    setArea(e.areaM2 ?? "");
  };
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("new.title")}</DialogTitle>
      <DialogDescription>{t("new.hint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (from === "copy" && !source) return;
          run(
            () =>
              createEstimateAction({
                from:
                  from === "copy"
                    ? { kind: "copy", versionId: source!.id }
                    : from === "blank"
                      ? { kind: "blank" }
                      : { kind: "template", templateId: from },
                title,
                clientId: client?.id ?? null,
                regionId,
                areaM2: area,
              }),
            (r) => {
              // said after the copy, and left long enough to read on the new estimate
              const notes = [
                r.keptOldPrices ? t("new.keptOldPrices", { n: r.keptOldPrices }) : null,
                r.lostContractor ? t("new.lostContractor", { n: r.lostContractor }) : null,
              ].filter((x) => x !== null);
              if (notes.length) toast.warning(notes.join(" "), { duration: 30_000, closeButton: true });
              router.push(`/estimates/${r.estimateId}/v/${r.versionNo}`);
            },
            { inline: true },
          );
        }}
      >
        <Field id="n-title" label={t("new.titleField")}>
          <Input
            id="n-title"
            name="title"
            required
            minLength={2}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("new.titlePlaceholder")}
          />
        </Field>
        <ClientPicker
          id="n-client"
          value={client}
          onChange={setClient}
          onBlocked={setBlocked}
          canCreate={canCreateClient}
          hint={t("new.clientHint")}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="n-region" label={t("list.region")}>
            <NativeSelect
              id="n-region"
              name="regionId"
              required
              value={regionId}
              onChange={(e) => setRegionId(e.target.value)}
            >
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="n-area" label={t("new.area")}>
            <Input
              id="n-area"
              name="areaM2"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              inputMode="decimal"
              dir="ltr"
              className="text-start tabular"
            />
          </Field>
        </div>
        <Field id="n-from" label={t("new.from")}>
          <NativeSelect id="n-from" value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="blank">{t("new.blank")}</option>
            <option value="copy">{t("new.copy")}</option>
            {templates.map((tp) => (
              <option key={tp.id} value={tp.id}>
                {t("new.fromTemplate", { title: tp.title })}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {from === "copy" ? (
          <Field id="n-source" label={t("new.source")} hint={t("new.copyHint")}>
            <Combobox<CopyOption>
              id="n-source"
              value={source}
              onChange={pickSource}
              search={searchEstimates}
              placeholder={t("list.search")}
              emptyText={tc("noResults")}
              loadingText={tc("searching")}
              clearLabel={tc("clear")}
            />
          </Field>
        ) : null}
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending} disabled={blocked || (from === "copy" && !source)}>
            {t("new.create")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
