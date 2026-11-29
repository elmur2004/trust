"use client";
import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { clientChangeOrderDecisionAction } from "../actions";

/** Approve or reject a submitted change order (a rejection needs a reason). */
export function ChangeOrderDecision({ projectId, changeOrderId }: { projectId: string; changeOrderId: string }) {
  const t = useTranslations("portalPages");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [deciding, setDeciding] = useState<"APPROVED" | "REJECTED" | null>(null);
  const decide = (decision: "APPROVED" | "REJECTED") => (
    setDeciding(decision),
    run(
      () =>
        clientChangeOrderDecisionAction({
          projectId,
          changeOrderId,
          decision,
          rejectReason: decision === "REJECTED" ? reason : null,
        }),
      () => (toast.success(t("decided")), router.refresh()),
      { inline: true },
    )
  );
  return (
    <div className="space-y-2">
      {rejecting ? (
        <Field id={`co-${changeOrderId}`} label={t("rejectReason")}>
          <Textarea id={`co-${changeOrderId}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
      <InlineError error={error} />
      <div className="flex flex-wrap gap-2">
        {!rejecting ? (
          <Button
            size="lg"
            className="flex-1"
            loading={pending && deciding === "APPROVED"}
            disabled={pending}
            onClick={() => decide("APPROVED")}
          >
            <Check aria-hidden />
            {t("approve")}
          </Button>
        ) : null}
        <Button
          size="lg"
          className="flex-1"
          variant={rejecting ? "danger" : "secondary"}
          loading={pending && deciding === "REJECTED"}
          disabled={pending || (rejecting && reason.trim().length < 3)}
          onClick={() => (rejecting ? decide("REJECTED") : setRejecting(true))}
        >
          <X aria-hidden />
          {t("reject")}
        </Button>
        {rejecting ? (
          <Button size="lg" variant="ghost" disabled={pending} onClick={() => (setRejecting(false), setReason(""))}>
            {t("back")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
