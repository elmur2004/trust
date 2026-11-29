"use client";
import { AlertTriangle, ArrowLeftRight, LayoutGrid, Plus, Rows3 } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState, type DragEvent } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/trust/empty-state";
import { InlineError } from "@/components/trust/inline-error";
import { StatusChip } from "@/components/trust/status-chip";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Pager, SearchBox, SelectFilter, useUrlParams } from "@/components/trust/url-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, NativeSelect, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Card } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { cn } from "@/lib/utils";
import { moveStageAction } from "../actions";
import type { ClientCard } from "../repo";
import { SOURCES } from "../schema";
import { canManualMove, LOST_REASONS, STAGES, type LostReasonCode, type Stage } from "../stage";
import { ClientSheet } from "./client-form";

type Column = { stage: Stage; count: number; cards: ClientCard[] };

const STAGE_TONE: Record<Stage, "neutral" | "info" | "gold" | "warning" | "success" | "danger"> = {
  LEAD: "neutral",
  VISIT: "info",
  QUOTATION: "warning",
  ESTIMATE: "gold",
  CONTRACT: "success",
  EXECUTION: "success",
  HANDOVER: "neutral",
  LOST: "danger",
};

export function StageChip({ stage }: { stage: Stage }) {
  const t = useTranslations("crm.stages");
  return <StatusChip tone={STAGE_TONE[stage]}>{t(stage)}</StatusChip>;
}

export function PipelineScreen({
  view,
  board,
  table,
  page,
  regions,
  staff,
  canManage,
}: {
  view: "board" | "table";
  board: Column[] | null;
  table: { rows: ClientCard[]; total: number; pageSize: number } | null;
  page: number;
  regions: { id: string; nameAr: string }[];
  staff: { id: string; name: string }[];
  canManage: boolean;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { sp, set } = useUrlParams();
  const overdueOn = sp.get("overdue") === "true";
  const [sheet, setSheet] = useState(false);
  const [lost, setLost] = useState<ClientCard | null>(null);
  const { run, pending } = useActionRunner();

  const move = (c: ClientCard, to: Stage) => {
    if (to === c.stage) return;
    const check = canManualMove(c.stage, to, { lostReason: to === "LOST" ? "OTHER" : null });
    if (!check.ok) {
      toast.error(t(`moveErrors.${check.code}`));
      return;
    }
    if (to === "LOST") {
      setLost(c);
      return;
    }
    run(
      () => moveStageAction({ clientId: c.id, to, expectedUpdatedAt: c.updatedAt }),
      () => toast.success(t("moved", { stage: t(`stages.${to}`) })),
    );
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("search")} />
        <SelectFilter
          param="source"
          label={t("fields.source")}
          allLabel={t("allSources")}
          options={SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) }))}
        />
        <SelectFilter
          param="ownerUserId"
          label={t("fields.owner")}
          allLabel={t("allOwners")}
          options={staff.map((u) => ({ value: u.id, label: u.name }))}
        />
        {view === "table" ? (
          <SelectFilter
            param="stage"
            label={t("fields.stage")}
            allLabel={t("allStages")}
            options={STAGES.map((s) => ({ value: s, label: t(`stages.${s}`) }))}
          />
        ) : null}
        <Button
          variant={overdueOn ? "primary" : "secondary"}
          aria-pressed={overdueOn}
          onClick={() => set({ overdue: overdueOn ? null : "true" })}
        >
          <AlertTriangle aria-hidden />
          {t("overdue")}
        </Button>
        <div className="inline-flex rounded-control ring-1 ring-ink-200" role="group" aria-label={t("view")}>
          <Button
            variant={view === "board" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={view === "board"}
            onClick={() => set({ view: null })}
          >
            <LayoutGrid aria-hidden />
            {t("board")}
          </Button>
          <Button
            variant={view === "table" ? "primary" : "ghost"}
            size="sm"
            aria-pressed={view === "table"}
            onClick={() => set({ view: "table" })}
          >
            <Rows3 aria-hidden />
            {t("table")}
          </Button>
        </div>
        {canManage ? (
          <Button onClick={() => setSheet(true)}>
            <Plus aria-hidden />
            {t("new")}
          </Button>
        ) : null}
      </div>

      {view === "board" && board ? (
        <div className="flex gap-3 overflow-x-auto pb-4" aria-busy={pending || undefined}>
          {board.map((col) => (
            <BoardColumn key={col.stage} col={col} canManage={canManage} onMove={move} />
          ))}
        </div>
      ) : null}

      {view === "table" && table ? (
        <Card className="overflow-hidden p-0 md:p-0">
          {table.rows.length === 0 ? (
            <EmptyState title={t("empty")} />
          ) : (
            <Table caption={t("title")}>
              <THead>
                <tr>
                  <Th>{t("fields.name")}</Th>
                  <Th>{t("fields.phone")}</Th>
                  <Th>{t("fields.stage")}</Th>
                  <Th>{t("fields.owner")}</Th>
                  <Th>{t("fields.nextAction")}</Th>
                </tr>
              </THead>
              <TBody>
                {table.rows.map((c) => (
                  <Tr key={c.id}>
                    <Td>
                      <Link href={`/clients/${c.id}`} className="font-medium text-ink-900 hover:underline">
                        {c.name}
                      </Link>
                      <span className="block text-xs text-ink-500">
                        <bdi dir="ltr">{c.code}</bdi>
                      </span>
                    </Td>
                    <Td>
                      <bdi dir="ltr">{c.phone}</bdi>
                    </Td>
                    <Td>
                      <StageChip stage={c.stage} />
                    </Td>
                    <Td className="text-ink-500">{c.ownerName ?? "—"}</Td>
                    <Td className={c.overdue ? "text-danger-600" : "text-ink-500"}>{c.nextAction ?? "—"}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
          <Pager
            page={page}
            total={table.total}
            pageSize={table.pageSize}
            labels={{ prev: tc("prev"), next: tc("next"), of: tc("pages") }}
          />
        </Card>
      ) : null}

      <Sheet open={sheet} onOpenChange={setSheet}>
        {sheet ? <ClientSheet regions={regions} staff={staff} onDone={() => setSheet(false)} /> : null}
      </Sheet>
      <Dialog open={lost !== null} onOpenChange={(o) => !o && setLost(null)}>
        {lost ? <LostDialog client={lost} onDone={() => setLost(null)} /> : null}
      </Dialog>
    </>
  );
}

function BoardColumn({
  col,
  canManage,
  onMove,
}: {
  col: Column;
  canManage: boolean;
  onMove: (c: ClientCard, to: Stage) => void;
}) {
  const t = useTranslations("crm");
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const raw = e.dataTransfer.getData("application/x-trust-client");
    if (!raw) return;
    onMove(JSON.parse(raw) as ClientCard, col.stage);
  };
  return (
    <section
      aria-label={`${t(`stages.${col.stage}`)} (${col.count})`}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-card bg-ink-100/60 p-2 transition-colors",
        over && "bg-gold-100",
      )}
      onDragOver={(e) => {
        if (!canManage) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      data-testid={`stage-${col.stage}`}
    >
      <header className="flex items-center justify-between px-2 py-2">
        <h2 className="font-display text-sm text-ink-900">{t(`stages.${col.stage}`)}</h2>
        <span className="rounded-full bg-surface px-2 text-xs text-ink-500 tabular">{col.count}</span>
      </header>
      <ul className="flex min-h-24 flex-col gap-2">
        {col.cards.map((c) => (
          <li key={c.id}>
            <ClientCardView card={c} canManage={canManage} onMove={onMove} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClientCardView({
  card,
  canManage,
  onMove,
}: {
  card: ClientCard;
  canManage: boolean;
  onMove: (c: ClientCard, to: Stage) => void;
}) {
  const t = useTranslations("crm");
  const locale = useLocale();
  const df = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    dateStyle: "short",
    timeZone: "Africa/Cairo",
  });
  return (
    <article
      draggable={canManage}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-trust-client", JSON.stringify(card));
        e.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "rounded-panel bg-surface p-3 text-sm shadow-card",
        canManage && "cursor-grab active:cursor-grabbing",
      )}
      data-testid={`client-card-${card.code}`}
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/clients/${card.id}`} className="min-w-0 font-medium text-ink-900 hover:underline">
          {card.name}
        </Link>
        {canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${t("moveTo")} — ${card.name}`}>
                <ArrowLeftRight aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {STAGES.filter((s) => canManualMove(card.stage, s, { lostReason: "OTHER" }).ok).map((s) => (
                <DropdownMenuItem key={s} onSelect={() => onMove(card, s)}>
                  {t("moveTo")}: {t(`stages.${s}`)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-ink-500">
        <bdi dir="ltr">{card.phone}</bdi>
        {card.regionName ? ` · ${card.regionName}` : ""}
      </p>
      {card.nextAction ? (
        <p className={cn("mt-2 text-xs", card.overdue ? "font-medium text-danger-600" : "text-ink-700")}>
          {card.nextAction}
          {card.nextActionAt ? <span className="tabular"> · {df.format(new Date(card.nextActionAt))}</span> : null}
        </p>
      ) : null}
      {card.lostReasonCode ? (
        <p className="mt-1 text-xs text-danger-600">{t(`lostReasons.${card.lostReasonCode}`)}</p>
      ) : null}
    </article>
  );
}

function LostDialog({ client, onDone }: { client: ClientCard; onDone: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { run, pending, error } = useActionRunner();
  return (
    <DialogContent closeLabel={tc("close")}>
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
            {tc("confirm")}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
