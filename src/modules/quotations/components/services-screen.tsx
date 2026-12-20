"use client";
import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { FilterBar } from "@/components/trust/url-filters";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { normalizeNumberInput } from "@/lib/digits";
import { saveServiceAction, setServiceActiveAction } from "../actions";
import { BASES, SERVICE_CODES } from "../schema";

type Svc = {
  id: string;
  code: string | null;
  nameAr: string;
  nameEn: string | null;
  basis: string;
  defaultPrice: string;
  isFree: boolean;
  isActive: boolean;
  sortOrder: number;
};

export function ServicesScreen({ services, canEdit }: { services: Svc[]; canEdit: boolean }) {
  const t = useTranslations("services");
  const tc = useTranslations("common");
  const [edit, setEdit] = useState<Svc | "new" | null>(null);
  const { run, pending } = useActionRunner();
  return (
    <>
      {canEdit ? (
        <FilterBar
          action={
            <Button onClick={() => setEdit("new")}>
              <Plus aria-hidden />
              {t("new")}
            </Button>
          }
        />
      ) : null}
      <Card className="overflow-clip p-0 md:p-0">
        {services.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          <Table stack caption={t("title")}>
            <THead>
              <tr>
                <Th>{t("name")}</Th>
                <Th>{t("basis")}</Th>
                <Th numeric>{t("price")}</Th>
                <Th>
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {services.map((s) => (
                <Tr key={s.id} className={s.isActive ? undefined : "opacity-60"}>
                  <Td className="font-medium text-ink-900 max-sm:pe-20!" lead>
                    {s.nameAr}
                    {!s.isActive ? (
                      <StatusChip className="ms-2" tone="neutral">
                        {tc("archived")}
                      </StatusChip>
                    ) : null}
                  </Td>
                  <Td className="text-ink-500" label={t("basis")}>
                    {t(`bases.${s.basis}`)}
                  </Td>
                  <Td numeric label={t("price")}>
                    {s.isFree ? (
                      <StatusChip tone="success">{t("free")}</StatusChip>
                    ) : (
                      <MoneyText value={s.defaultPrice} />
                    )}
                  </Td>
                  <Td corner className="text-end whitespace-nowrap">
                    {canEdit ? (
                      <>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${tc("edit")} — ${s.nameAr}`}
                          onClick={() => setEdit(s)}
                        >
                          <Pencil aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={pending}
                          aria-label={`${s.isActive ? tc("archive") : tc("restore")} — ${s.nameAr}`}
                          onClick={() =>
                            run(
                              () => setServiceActiveAction({ id: s.id, active: !s.isActive }),
                              () => toast.success(tc("saved")),
                            )
                          }
                        >
                          {s.isActive ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
                        </Button>
                      </>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Sheet open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        {edit ? <ServiceSheet s={edit === "new" ? null : edit} onDone={() => setEdit(null)} /> : null}
      </Sheet>
    </>
  );
}

function ServiceSheet({ s, onDone }: { s: Svc | null; onDone: () => void }) {
  const t = useTranslations("services");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  const [free, setFree] = useState(s?.isFree ?? false);
  return (
    <SheetContent closeLabel={tc("close")}>
      <form
        className="flex h-full flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const v = (k: string) => String(f.get(k) ?? "");
          run(
            () =>
              saveServiceAction({
                id: s?.id,
                code: v("code") as (typeof SERVICE_CODES)[number] | "",
                nameAr: v("nameAr"),
                nameEn: v("nameEn"),
                basis: v("basis") as (typeof BASES)[number],
                defaultPrice: free ? "0" : normalizeNumberInput(v("price")) || "0",
                isFree: free,
                sortOrder: Number(v("sortOrder") || 0),
              }),
            () => {
              toast.success(tc("saved"));
              onDone();
            },
            { inline: true },
          );
        }}
      >
        <SheetHeader>
          <SheetTitle>{s ? s.nameAr : t("new")}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <Field id="s-name" label={t("name")}>
            <Input id="s-name" name="nameAr" defaultValue={s?.nameAr} required autoFocus />
          </Field>
          <Field id="s-name-en" label={t("nameEn")}>
            <Input id="s-name-en" name="nameEn" defaultValue={s?.nameEn ?? ""} dir="ltr" className="text-start" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="s-basis" label={t("basis")}>
              <NativeSelect id="s-basis" name="basis" defaultValue={s?.basis ?? "FIXED"}>
                {BASES.map((b) => (
                  <option key={b} value={b}>
                    {t(`bases.${b}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="s-price" label={t("price")}>
              <Input
                id="s-price"
                name="price"
                defaultValue={s?.defaultPrice ?? ""}
                disabled={free}
                inputMode="decimal"
                dir="ltr"
                className="text-start tabular"
              />
            </Field>
            <Field id="s-code" label={t("code")}>
              <NativeSelect id="s-code" name="code" defaultValue={s?.code ?? ""}>
                <option value="">{tc("none")}</option>
                {SERVICE_CODES.map((c) => (
                  <option key={c} value={c}>
                    {t(`codes.${c}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="s-order" label={t("order")}>
              <Input id="s-order" name="sortOrder" type="number" min={0} defaultValue={s?.sortOrder ?? 0} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <Checkbox checked={free} onChange={(e) => setFree(e.target.checked)} />
            {t("free")}
          </label>
          <InlineError error={error} />
        </SheetBody>
        <SheetFooter>
          <Button type="submit" loading={pending}>
            {tc("save")}
          </Button>
        </SheetFooter>
      </form>
    </SheetContent>
  );
}
