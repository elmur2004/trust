import { BellRing, ChevronLeft, KeyRound, MessagesSquare, Wallet } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { MoreActions } from "./more-actions";

export default async function FieldMore() {
  const ctx = await requireCtx();
  const t = await getTranslations();
  return (
    <div className="space-y-4">
      <h1 className="font-display text-xl text-ink-900">{t("field.more.title")}</h1>

      <Card>
        <p className="text-xs text-ink-500">{t("field.more.account")}</p>
        <p className="mt-1 font-medium text-ink-900">{ctx.name}</p>
        <p className="text-sm text-ink-500">
          {t(`roles.${ctx.role}`)} · <span dir="ltr">{ctx.username}</span>
        </p>
      </Card>

      <Card className="p-0 md:p-0">
        <ul className="divide-y divide-ink-200">
          {can(ctx, "payroll.viewOwnPayslip", LIST) ? (
            <li>
              <Link
                href="/field/payslip"
                className="flex min-h-14 items-center gap-3 px-4 text-ink-900 hover:bg-ink-100"
              >
                <Wallet className="size-5 text-ink-500" aria-hidden />
                <span className="flex-1">
                  {t("field.more.payslip")}
                  <span className="block text-xs text-ink-500">{t("field.more.payslipHint")}</span>
                </span>
                <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
              </Link>
            </li>
          ) : null}
          {can(ctx, "chat.internal", LIST) || can(ctx, "chat.client", LIST) ? (
            <li>
              <Link href="/field/chat" className="flex min-h-14 items-center gap-3 px-4 text-ink-900 hover:bg-ink-100">
                <MessagesSquare className="size-5 text-ink-500" aria-hidden />
                <span className="flex-1">{t("field.more.chats")}</span>
                <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
              </Link>
            </li>
          ) : null}
          <li>
            <Link
              href="/field/notifications"
              className="flex min-h-14 items-center gap-3 px-4 text-ink-900 hover:bg-ink-100"
            >
              <BellRing className="size-5 text-ink-500" aria-hidden />
              <span className="flex-1">{t("field.more.notifications")}</span>
              <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
            </Link>
          </li>
          <li>
            <Link
              href="/change-password"
              className="flex min-h-14 items-center gap-3 px-4 text-ink-900 hover:bg-ink-100"
            >
              <KeyRound className="size-5 text-ink-500" aria-hidden />
              <span className="flex-1">{t("field.more.changePassword")}</span>
              <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
            </Link>
          </li>
        </ul>
      </Card>

      <MoreActions />
    </div>
  );
}
