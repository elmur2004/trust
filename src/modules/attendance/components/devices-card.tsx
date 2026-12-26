"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useConfirm } from "@/components/trust/confirm";
import { StatusChip } from "@/components/trust/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { cairoDmy } from "@/lib/time";
import { approveDeviceAction, revokeDeviceAction } from "../actions";
import type { DeviceRow } from "../repo";

const platform = (ua: string | null) =>
  !ua
    ? "other"
    : /iphone|ipad/i.test(ua)
      ? "iphone"
      : /android/i.test(ua)
        ? "android"
        : /windows|macintosh|linux/i.test(ua)
          ? "computer"
          : "other";

/** Employee page: the phones registered to the person's account. */
export function DevicesCard({
  devices,
  canManage,
  canApprove,
}: {
  devices: DeviceRow[];
  canManage: boolean;
  /** Nobody approves their own phone (except the owner). */
  canApprove: boolean;
}) {
  const t = useTranslations("attendance.devices");
  const router = useRouter();
  const { run, pending } = useActionRunner();
  const [ask, confirmDialog] = useConfirm();
  const name = (d: DeviceRow) => d.label || t(`platform.${platform(d.userAgent)}`);
  const done = (message: string) => () => {
    toast.success(message);
    router.refresh();
  };
  const revoke = async (d: DeviceRow) => {
    const yes = await ask({
      title: t("revokeTitle", { name: name(d) }),
      body: t("revokeBody"),
      action: t("revoke"),
      danger: true,
    });
    if (yes) run(() => revokeDeviceAction({ deviceId: d.id }), done(t("revoked")));
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg text-ink-900">{t("title")}</h2>
      {devices.length === 0 ? <p className="text-sm text-ink-500">{t("empty")}</p> : null}
      <ul className="divide-y divide-ink-100">
        {devices.map((d) => (
          <li key={d.id} className="space-y-2 py-3">
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-900">
              <span className="font-medium">{name(d)}</span>
              <span className="text-ink-500">{t(`platform.${platform(d.userAgent)}`)}</span>
              <StatusChip tone={d.revoked ? "danger" : d.approved ? "success" : "warning"}>
                {t(d.revoked ? "stateRevoked" : d.approved ? "stateApproved" : "statePending")}
              </StatusChip>
            </p>
            <p className="text-xs text-ink-500">
              {t("used", { first: cairoDmy(d.firstSeenAt), last: cairoDmy(d.lastSeenAt) })}
            </p>
            {canManage && !d.revoked ? (
              <div className="flex flex-wrap gap-2">
                {!d.approved && canApprove ? (
                  <Button
                    size="sm"
                    variant="tonal"
                    disabled={pending}
                    onClick={() => run(() => approveDeviceAction({ deviceId: d.id }), done(t("approved")))}
                  >
                    {t("approve")}
                  </Button>
                ) : null}
                <Button size="sm" variant="quiet-danger" disabled={pending} onClick={() => revoke(d)}>
                  {t("revoke")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {confirmDialog}
    </Card>
  );
}
