"use client";
/** "انقل إلى": the one way a client's stage is changed by hand — board cards, table rows and the client's page. */
import { ArrowLeftRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, NativeSelect, Textarea } from "@/components/ui/input";
import { useActionRunner } from "@/lib/actions/use-action";
import { moveStageAction } from "../actions";
import { canManualMove, LOST_REASONS, STAGES, type LostReasonCode, type Stage } from "../stage";

export interface MovableClient {
  id: string;
  name: string;
  stage: Stage;
  updatedAt: string;
  projectStage: Stage | null;
}

/** Moves a client; LOST asks for the reason first. Render `dialog` once next to whatever calls `move`. */
export function useStageMove() {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const [lost, setLost] = useState<MovableClient | null>(null);
  const { run, pending } = useActionRunner();
  const move = (c: MovableClient, to: Stage) => {
    if (to === c.stage) return;
    const check = canManualMove(c.stage, to, { lostReason: "OTHER", projectStage: c.projectStage });
    if (!check.ok) return void toast.error(t(`moveErrors.${check.code}`));
    if (to === "LOST") return setLost(c);
    run(
      () => moveStageAction({ clientId: c.id, to, expectedUpdatedAt: c.updatedAt }),
      () => toast.success(t("moved", { stage: t(`stages.${to}`) })),
    );
  };
  const dialog = (
    <Dialog open={lost !== null} onOpenChange={(o) => !o && setLost(null)}>
      {lost ? <LostDialog client={lost} onDone={() => setLost(null)} closeLabel={tc("close")} /> : null}
    </Dialog>
  );
  return { move, dialog, pending };
}

export function StageMenu({
  client,
  onMove,
  compact,
}: {
  client: MovableClient;
  onMove: (c: MovableClient, to: Stage) => void;
  /** An icon on a card or a table row; a labelled button on the client's page. */
  compact?: boolean;
}) {
  const t = useTranslations("crm");
  const lost = client.stage === "LOST";
  const targets = STAGES.filter(
    (s) => canManualMove(client.stage, s, { lostReason: "OTHER", projectStage: client.projectStage }).ok,
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button variant="ghost" size="icon-sm" aria-label={`${t("moveTo")} — ${client.name}`}>
            <ArrowLeftRight aria-hidden />
          </Button>
        ) : (
          <Button variant="secondary">
            <ArrowLeftRight aria-hidden />
            {lost ? t("reopen") : t("changeStage")}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {targets.map((s) => (
          <DropdownMenuItem
            key={s}
            className={s === "LOST" ? "text-danger-600" : undefined}
            onSelect={() => onMove(client, s)}
          >
            {lost ? t("reopenTo", { stage: t(`stages.${s}`) }) : `${t("moveTo")}: ${t(`stages.${s}`)}`}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LostDialog({ client, onDone, closeLabel }: { client: MovableClient; onDone: () => void; closeLabel: string }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  return (
    <DialogContent closeLabel={closeLabel}>
      <DialogTitle>{t("lostTitle")}</DialogTitle>
      <DialogDescription>{client.name}</DialogDescription>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run(
            () =>
              moveStageAction({
                clientId: client.id,
                to: "LOST",
                lostReasonCode: String(f.get("reason")) as LostReasonCode,
                note: String(f.get("note") ?? ""),
                expectedUpdatedAt: client.updatedAt,
              }),
            onDone,
            { inline: true },
          );
        }}
      >
        <Field id="l-reason" label={t("lostReason")}>
          <NativeSelect id="l-reason" name="reason" required defaultValue="PRICE">
            {LOST_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`lostReasons.${r}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="l-note" label={tc("notes")}>
          <Textarea id="l-note" name="note" />
        </Field>
        <InlineError error={error} />
        <div className="flex justify-end">
          <Button type="submit" variant="danger" loading={pending}>
            {t("markLost")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
