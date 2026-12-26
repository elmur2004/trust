"use client";
/** Start a quotation from the list or from the "جديد" menu: pick the client, then edit it on its own page. */
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { clientOptionsAction } from "@/modules/estimates/actions";
import { createQuotationAction } from "@/modules/quotations/actions";
import { useOpenOnParam } from "./use-open-on-param";

export function NewQuotationButton() {
  const t = useTranslations("search.quotation");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [client, setClient] = useState<ComboOption | null>(null);
  const { run, pending, error, setError } = useActionRunner();
  useOpenOnParam("new", () => setOpen(true));
  const search = useCallback(async (q: string) => {
    const r = await clientOptionsAction({ q });
    return r.ok ? r.data : [];
  }, []);
  return (
    <>
      <Button onClick={() => (setError(null), setOpen(true))}>
        <Plus aria-hidden />
        {t("new")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>{t("new")}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!client) return;
              run(
                () => createQuotationAction({ clientId: client.id, serviceIds: [] }),
                (r) => router.push(`/quotations/${r.quotationId}`),
                { inline: true },
              );
            }}
          >
            <Field id="quick-client" label={t("client")}>
              <Combobox
                id="quick-client"
                value={client}
                onChange={setClient}
                search={search}
                placeholder={t("clientSearch")}
                emptyText={tc("noResults")}
                loadingText={tc("searching")}
                clearLabel={tc("clear")}
              />
            </Field>
            <InlineError error={error} />
            <div className="flex justify-end">
              <Button type="submit" loading={pending} disabled={!client}>
                {t("create")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
