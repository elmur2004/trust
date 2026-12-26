"use client";
import { FilePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionRunner } from "@/lib/actions/use-action";
import { reinvoiceQuotationAction } from "../actions";

/** A quotation whose invoices are all void: a new draft with the same amounts, opened straight away. */
export function ReinvoiceButton({ quotationId }: { quotationId: string }) {
  const t = useTranslations("invoiceExtra");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  return (
    <Button
      loading={pending}
      onClick={() =>
        run(
          () => reinvoiceQuotationAction({ quotationId }),
          (r) => {
            toast.success(t("created"));
            router.push(`/finance/invoices/${r.invoiceId}`);
          },
        )
      }
    >
      <FilePlus aria-hidden />
      {t("reinvoice")}
    </Button>
  );
}
