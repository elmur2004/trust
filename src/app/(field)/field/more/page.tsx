import {
  BellRing,
  CalendarCheck,
  Camera,
  ChevronLeft,
  KeyRound,
  MessagesSquare,
  Smartphone,
  Wallet,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/skeleton";
import { can, LIST } from "@/lib/auth/permissions";
import { requireCtx } from "@/lib/auth/session";
import { UnreadBadge } from "@/modules/chat/components/unread-badge";
import { MoreActions } from "./more-actions";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "more");

export default async function FieldMore() {
  const ctx = await requireCtx();
  const t = await getTranslations();
  const links = [
    {
      key: "payslip",
      href: "/field/payslip",
      icon: Wallet,
      show: can(ctx, "payroll.viewOwnPayslip", LIST),
      hint: t("field.more.payslipHint"),
    },
    { key: "visits", href: "/field/visits", icon: CalendarCheck, show: can(ctx, "visit.viewOwn", LIST) },
    {
      key: "chats",
      href: "/field/chat",
      icon: MessagesSquare,
      show: can(ctx, "chat.internal", LIST) || can(ctx, "chat.client", LIST),
    },
    { key: "photos", href: "/field/photos", icon: Camera, show: can(ctx, "media.upload", LIST) },
    // the storekeeper watches every store, not only the site they are at
    { key: "inventory", href: "/inventory", icon: Warehouse, show: can(ctx, "inventory.view") },
    // the setup screen is about checking in; the others turn notifications on from the notifications page
    { key: "setup", href: "/field/onboarding", icon: Smartphone, show: can(ctx, "attendance.checkIn", LIST) },
    { key: "notifications", href: "/field/notifications", icon: BellRing, show: true },
    { key: "changePassword", href: "/change-password", icon: KeyRound, show: true },
  ];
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
          {links
            .filter((l) => l.show)
            .map(({ key, href, icon: Icon, hint }) => (
              <li key={key}>
                <Link href={href} className="flex min-h-14 items-center gap-3 px-4 text-ink-900 hover:bg-ink-100">
                  <Icon className="size-5 text-ink-500" aria-hidden />
                  <span className="flex-1">
                    {t(`field.more.${key}`)}
                    {hint ? <span className="block text-xs text-ink-500">{hint}</span> : null}
                  </span>
                  {key === "chats" ? <UnreadBadge /> : null}
                  <ChevronLeft className="size-4 text-ink-400 ltr:-scale-x-100" aria-hidden />
                </Link>
              </li>
            ))}
        </ul>
      </Card>

      <MoreActions />
    </div>
  );
}
