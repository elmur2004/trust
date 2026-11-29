"use client";
import { FilePlus2, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { MoneyText } from "@/components/trust/money-text";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { deleteTemplateAction } from "../actions";

export function TemplatesScreen({
  templates,
  canEdit,
}: {
  templates: { id: string; title: string; versionId: string | null; lines: number; grandTotal: string }[];
  canEdit: boolean;
}) {
  const t = useTranslations("estimates.templates");
  const tc = useTranslations("common");
  const { run, pending } = useActionRunner();
  return (
    <Card className="overflow-hidden p-0 md:p-0">
      {templates.length === 0 ? (
        <EmptyState title={t("empty")} body={t("emptyBody")} />
      ) : (
        <Table caption={t("title")}>
          <THead>
            <tr>
              <Th>{t("name")}</Th>
              <Th numeric>{t("lines")}</Th>
              <Th numeric>{t("total")}</Th>
              <Th>
                <span className="sr-only">{tc("actions")}</span>
              </Th>
            </tr>
          </THead>
          <TBody>
            {templates.map((x) => (
              <Tr key={x.id}>
                <Td className="font-medium text-ink-900">{x.title}</Td>
                <Td numeric>{x.lines}</Td>
                <Td numeric>
                  <MoneyText value={x.grandTotal} />
                </Td>
                <Td className="text-end whitespace-nowrap">
                  {canEdit ? (
                    <>
                      <Button size="sm" asChild>
                        <Link href={`/estimates?new=1&template=${x.id}`}>
                          <FilePlus2 aria-hidden />
                          {t("use")}
                        </Link>
                      </Button>
                      <Button size="icon-sm" variant="ghost" asChild aria-label={`${tc("edit")} — ${x.title}`}>
                        <Link href={`/estimates/${x.id}/v/1`}>
                          <Pencil aria-hidden />
                        </Link>
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={pending}
                        aria-label={`${t("delete")} — ${x.title}`}
                        onClick={() =>
                          window.confirm(t("confirmDelete")) &&
                          run(
                            () => deleteTemplateAction({ templateId: x.id }),
                            () => toast.success(t("deleted")),
                          )
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </>
                  ) : null}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
