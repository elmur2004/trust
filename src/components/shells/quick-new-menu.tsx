"use client";
/** The top bar's "جديد" menu: the same shortcuts Ctrl+K offers, only those the role may use. */
import { Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Role } from "@/lib/auth/permissions";
import { quickActions } from "@/modules/search/actions-list";

export function QuickNewMenu({ role }: { role: Role }) {
  const t = useTranslations("search");
  const actions = quickActions(role);
  if (actions.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="sm" className="min-h-11">
          <Plus aria-hidden />
          {t("new")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((a) => (
          <DropdownMenuItem key={a.key} asChild>
            <Link href={a.href}>{t(`actions.${a.key}`)}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
