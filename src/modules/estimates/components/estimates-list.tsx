"use client";
import { FilePlus2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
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
import { clientOptionsAction, createEstimateAction } from "../actions";
import type { EstimateListRow } from "../repo";
import { EstimateStatusChip } from "./status";

type L = { id: string; nameAr: string };

export function EstimatesList({
  page,
  pageNo,
  regions,
  templates,
  canEdit,
  openNew,
}: {
  page: { rows: EstimateListRow[]; total: number; pageSize: number };
  pageNo: number;
  regions: L[];
  templates: { id: string; title: string }[];
  canEdit: boolean;
  openNew?: { templateId?: string; client?: ComboOption };
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(!!openNew);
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
          <ListEmpty ignore={["new", "template", "client"]}>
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
}: {
  regions: L[];
  templates: { id: string; title: string }[];
  initialTemplateId?: string;
  initialClient?: ComboOption;
}) {
  const t = useTranslations("estimates");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [client, setClient] = useState<ComboOption | null>(initialClient ?? null);
  const [templateId, setTemplateId] = useState(initialTemplateId ?? "");
  const searchClients = useCallback(async (q: string) => {
    const r = await clientOptionsAction({ q });
    return r.ok ? r.data : [];
  }, []);
  return (
    <DialogContent closeLabel={tc("close")}>
      <DialogTitle>{t("new.title")}</DialogTitle>
      <DialogDescription>{t("new.hint")}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run(
            () =>
              createEstimateAction({
                from: templateId ? { kind: "template", templateId } : { kind: "blank" },
                title: String(f.get("title") ?? ""),
                clientId: client?.id ?? null,
                regionId: String(f.get("regionId") ?? ""),
                areaM2: String(f.get("areaM2") ?? ""),
              }),
            (r) => router.push(`/estimates/${r.estimateId}/v/${r.versionNo}`),
            { inline: true },
          );
        }}
      >
        <Field id="n-title" label={t("new.titleField")}>
          <Input id="n-title" name="title" required minLength={2} placeholder={t("new.titlePlaceholder")} />
        </Field>
        <Field id="n-client" label={t("list.client")} hint={t("new.clientHint")}>
          <Combobox
            id="n-client"
            value={client}
            onChange={setClient}
            search={searchClients}
            placeholder={t("new.clientPlaceholder")}
            emptyText={tc("noResults")}
            loadingText={tc("searching")}
            clearLabel={tc("clear")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="n-region" label={t("list.region")}>
            <NativeSelect id="n-region" name="regionId" required defaultValue={regions[0]?.id}>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="n-area" label={t("new.area")}>
            <Input id="n-area" name="areaM2" inputMode="decimal" dir="ltr" className="text-start tabular" />
          </Field>
        </div>
        <Field id="n-from" label={t("new.from")}>
          <NativeSelect id="n-from" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="">{t("new.blank")}</option>
            {templates.map((tp) => (
              <option key={tp.id} value={tp.id}>
                {t("new.fromTemplate", { title: tp.title })}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" loading={pending}>
            {t("new.create")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
