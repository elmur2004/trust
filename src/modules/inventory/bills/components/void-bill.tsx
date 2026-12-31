"use client";
import { Ban } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { voidBillAction } from "../actions";

/** "إلغاء الفاتورة": asks why, then voids. `name` tells the rows of a list apart for a screen reader. */
export function VoidBillButton({
  billId,
  credit,
  name,
  size = "sm",
}: {
  billId: string;
  credit: boolean;
  name: string;
  size?: "sm" | "md";
}) {
  const t = useTranslations("supplierBills");
  const w = useTranslations(credit ? "supplierBills.creditNote" : "supplierBills.bill");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button
        type="button"
        size={size}
        variant="quiet-danger"
        aria-label={`${w("void")}: ${name}`}
        onClick={() => (setError(null), setReason(""), setOpen(true))}
      >
        <Ban aria-hidden />
        {w("void")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")}>
          <DialogTitle>
            {w("void")}: <bdi>{name}</bdi>
          </DialogTitle>
          <DialogDescription>{w("voidHint")}</DialogDescription>
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => voidBillAction({ billId, reason }),
                () => {
                  toast.success(w("voidedToast"));
                  setOpen(false);
                  router.refresh();
                },
                { inline: true },
              );
            }}
          >
            <Field id={`void-${billId}`} label={t("voidReason")}>
              <Textarea
                id={`void-${billId}`}
                required
                minLength={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <InlineError error={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" variant="danger" loading={pending}>
                {w("voidConfirm")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
