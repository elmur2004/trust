"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { dmy } from "@/lib/time";
import { releasePunchesAction } from "../actions";
import type { NumberRow } from "../repo";

/**
 * Employee page: punches in the file that came with another device number than today's. Usually an old number; when it
 * was typed by mistake they are somebody else's and can be given back. Nothing is shown while there is only one number.
 */
export function NumbersCard({
  employeeId,
  numbers,
  canManage,
}: {
  employeeId: string;
  numbers: NumberRow[];
  canManage: boolean;
}) {
  const t = useTranslations("attendance.numbers");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const old = numbers.filter((n) => !n.current);
  if (!old.length) return null;
  const release = async (n: NumberRow) => {
    const yes = await ask({
      title: t("releaseTitle", { ref: n.ref }),
      body: t("releaseBody"),
      action: t("release"),
      danger: true,
    });
    if (yes)
      run(
        () => releasePunchesAction({ employeeId, ref: n.ref }),
        (r) => {
          toast.success(t("released", { n: r.released }));
          router.refresh();
        },
      );
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg text-ink-900">{t("title")}</h2>
      <p className="text-sm text-ink-500">{t("hint")}</p>
      <ul className="divide-y divide-ink-100">
        {old.map((n) => (
          <li key={n.ref} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <p className="text-sm text-ink-900">
              {t.rich("row", { ref: n.ref, n: n.punches, from: dmy(n.from), to: dmy(n.to), b: (c) => <bdi>{c}</bdi> })}
            </p>
            {canManage ? (
              <Button size="sm" variant="quiet-danger" disabled={pending} onClick={() => release(n)}>
                {t("release")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <InlineError error={error} />
      {confirmDialog}
    </Card>
  );
}
