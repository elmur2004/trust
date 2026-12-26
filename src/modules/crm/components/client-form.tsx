"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useActionRunner } from "@/lib/actions/use-action";
import { createClientAction, updateClientAction } from "../actions";
import { keepCurrent } from "./keep-current";
import { SOURCES } from "../schema";

export interface ClientFormValues {
  id?: string;
  name?: string;
  phone?: string;
  phone2?: string | null;
  email?: string | null;
  regionId?: string | null;
  address?: string | null;
  source?: string | null;
  ownerUserId?: string | null;
  /** Shown when the owner or region in use is no longer offered. */
  ownerName?: string | null;
  regionName?: string | null;
  notes?: string | null;
}

/** New lead / edit client side sheet (quick: name + phone are enough). */
export function ClientSheet({
  initial,
  regions,
  staff,
  onDone,
}: {
  initial?: ClientFormValues;
  regions: { id: string; nameAr: string }[];
  staff: { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const people = keepCurrent<{ id: string; name: string; gone?: boolean }>(
    staff,
    initial?.ownerUserId ? { id: initial.ownerUserId, name: initial.ownerName ?? "—" } : null,
  );
  const places = keepCurrent<{ id: string; nameAr: string }>(
    regions,
    initial?.regionId ? { id: initial.regionId, nameAr: initial.regionName ?? "—" } : null,
  );
  return (
    <SheetContent closeLabel={tc("close")}>
      <form
        className="flex h-full flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const s = (k: string) => String(f.get(k) ?? "");
          const payload = {
            name: s("name"),
            phone: s("phone"),
            phone2: s("phone2"),
            email: s("email"),
            regionId: s("regionId"),
            address: s("address"),
            source: s("source") as (typeof SOURCES)[number] | "",
            ownerUserId: s("ownerUserId"),
            notes: s("notes"),
          };
          if (initial?.id)
            run(
              () => updateClientAction({ ...payload, id: initial.id! }),
              () => {
                toast.success(t("saved"));
                onDone();
              },
              { inline: true },
            );
          else
            run(
              () => createClientAction(payload),
              (r) => {
                toast.success(t("created", { code: r.code }));
                if (r.duplicatePhoneOf)
                  toast.warning(t("duplicatePhone", { name: r.duplicatePhoneOf.name, code: r.duplicatePhoneOf.code }));
                onDone();
                router.push(`/clients/${r.clientId}`);
              },
              { inline: true },
            );
        }}
      >
        <SheetHeader>
          <SheetTitle>{initial?.id ? t("edit") : t("new")}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <Field id="c-name" label={t("fields.name")}>
            <Input id="c-name" name="name" defaultValue={initial?.name} required minLength={2} autoFocus />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="c-phone" label={t("fields.phone")}>
              <Input
                id="c-phone"
                name="phone"
                defaultValue={initial?.phone}
                required
                inputMode="tel"
                dir="ltr"
                className="text-start"
              />
            </Field>
            <Field id="c-phone2" label={t("fields.phone2")}>
              <Input
                id="c-phone2"
                name="phone2"
                defaultValue={initial?.phone2 ?? ""}
                inputMode="tel"
                dir="ltr"
                className="text-start"
              />
            </Field>
            <Field id="c-source" label={t("fields.source")}>
              <NativeSelect id="c-source" name="source" defaultValue={initial?.source ?? ""}>
                <option value="">{tc("none")}</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {t(`sources.${s}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="c-region" label={t("fields.region")}>
              <NativeSelect id="c-region" name="regionId" defaultValue={initial?.regionId ?? ""}>
                <option value="">{tc("none")}</option>
                {places.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="c-owner" label={t("fields.owner")}>
              <NativeSelect id="c-owner" name="ownerUserId" defaultValue={initial?.ownerUserId ?? ""}>
                <option value="">{tc("none")}</option>
                {people.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.gone ? `${u.name} (${t("notListed")})` : u.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="c-email" label={t("fields.email")}>
              <Input
                id="c-email"
                name="email"
                type="email"
                defaultValue={initial?.email ?? ""}
                dir="ltr"
                className="text-start"
              />
            </Field>
          </div>
          <Field id="c-address" label={t("fields.address")}>
            <Input id="c-address" name="address" defaultValue={initial?.address ?? ""} />
          </Field>
          <Field id="c-notes" label={tc("notes")}>
            <Textarea id="c-notes" name="notes" defaultValue={initial?.notes ?? ""} />
          </Field>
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
