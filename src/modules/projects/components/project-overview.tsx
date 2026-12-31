"use client";
import { Ban, MapPin, Pencil } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { SumList, SumRow } from "@/components/trust/sum-list";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { MoneyText } from "@/components/trust/money-text";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/trust/table";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { useActionRunner } from "@/lib/actions/use-action";
import { formatPct } from "@/lib/money";
import { cancelProjectAction, linkPlanAction, setProjectStatusAction, updateProjectAction } from "../actions";
import type { ProjectDto } from "../repo";
import { isEnded } from "../status";
import { GeofencePicker } from "./geofence-picker";

const GeofenceMap = dynamic(() => import("./geofence-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full rounded-2xl" />,
});

export function ProjectOverview({
  p,
  canManage,
  regions,
  versions,
}: {
  p: ProjectDto;
  canManage: boolean;
  regions: { id: string; nameAr: string }[];
  versions: { versionId: string; label: string; clientId: string | null }[];
}) {
  const t = useTranslations("projects.overview");
  const tp = useTranslations("projects");
  const te = useTranslations("errors");
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const myVersions = versions.filter((v) => v.clientId === p.client.id);

  return (
    <div className="grid gap-4 lg:grid-cols-3 lg:grid-rows-[auto_1fr]">
      {p.status === "CANCELLED" ? (
        <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700 lg:col-span-3">
          {p.cancelReason ? t("cancelledWhy", { reason: p.cancelReason }) : t("cancelled")}
        </p>
      ) : null}
      <Card className="lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium text-ink-900">{t("details")}</h2>
          {canManage && !isEnded(p.status) ? (
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              <Pencil aria-hidden />
              {t("edit")}
            </Button>
          ) : null}
        </div>
        <dl className="phone-pair gap-x-4 gap-y-3 text-sm sm:grid-cols-2 sm:gap-x-6">
          <Row label={tp("address")} value={p.address ?? "—"} wide />
          <Row label={tp("region")} value={p.region?.nameAr ?? "—"} />
          <Row label={tp("startDate")} value={<DateText value={p.startDate} />} />
          <Row label={tp("plannedEndDate")} value={<DateText value={p.plannedEndDate} />} />
          <Row
            label={t("estimate")}
            value={
              p.estimate ? (
                <Link
                  href={`/estimates/${p.estimate.id}/v/${p.estimate.versionNo ?? 1}`}
                  className="text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900"
                >
                  <bdi dir="ltr">{p.estimate.number}</bdi> · {t("estimateVersion", { v: p.estimate.versionNo ?? 1 })}
                </Link>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  {t("noEstimate")}
                  {canManage && !isEnded(p.status) && myVersions.length ? (
                    <Button size="sm" variant="secondary" onClick={() => setLinking(true)}>
                      {t("linkPlan")}
                    </Button>
                  ) : null}
                </span>
              )
            }
          />
          <Row
            label={t("pendingMovements")}
            value={
              <Link
                href={`/projects/${p.id}/store`}
                className="tap-area tabular underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900"
              >
                {p.counts.pendingMovements}
              </Link>
            }
          />
        </dl>
      </Card>

      <div className="space-y-4 lg:row-span-2">
        {canManage && p.nextStatuses.length ? (
          <Card>
            <h2 className="mb-3 font-medium text-ink-900">{t("statusActions")}</h2>
            {p.activationBlockers.length ? (
              <div className="mb-3 rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
                <p className="font-medium">{t("blockers")}</p>
                <ul className="mt-1 list-disc ps-5">
                  {p.activationBlockers.map((b) => (
                    <li key={b}>{te(b)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {p.nextStatuses.map((s) => (
                <Button
                  key={s}
                  variant={s === "ACTIVE" || s === "HANDED_OVER" ? "primary" : "secondary"}
                  disabled={s === "ACTIVE" && p.activationBlockers.length > 0}
                  onClick={() => setMoving(s)}
                >
                  {t(`moveTo.${s}`)}
                </Button>
              ))}
            </div>
          </Card>
        ) : null}
        {canManage && p.canCancel ? (
          <Card>
            <p className="mb-3 text-sm text-ink-500">{t("cancelHint")}</p>
            <Button variant="quiet-danger" onClick={() => setCancelling(true)}>
              <Ban aria-hidden />
              {t("cancelProject")}
            </Button>
          </Card>
        ) : null}
        {p.contractValue || p.approvedChangeOrders.total !== null ? (
          <Card>
            <SumList>
              {p.contractValue ? (
                <SumRow label={t("contractValue")} strong>
                  <MoneyText value={p.contractValue} />
                </SumRow>
              ) : null}
              {p.approvedChangeOrders.total !== null ? (
                <SumRow label={`${t("approvedChangeOrders")} (${p.approvedChangeOrders.count})`}>
                  <MoneyText value={p.approvedChangeOrders.total} />
                </SumRow>
              ) : null}
            </SumList>
          </Card>
        ) : null}
        {p.costs ? (
          <Card>
            <h2 className="mb-2 font-medium text-ink-900">{t("costs")}</h2>
            {p.costs.length === 0 ? (
              <p className="text-sm text-ink-500">{t("noCosts")}</p>
            ) : (
              <SumList>
                {p.costs.map((c) => (
                  <SumRow key={c.source} label={t(`costSource.${c.source}`)}>
                    <MoneyText value={c.amount} />
                  </SumRow>
                ))}
              </SumList>
            )}
          </Card>
        ) : null}
      </div>

      <div className="space-y-4 lg:col-span-2">
        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-medium text-ink-900">
            <MapPin aria-hidden className="size-4 text-gold-700" />
            {t("geofence")}
          </h2>
          {p.lat && p.lng ? (
            <>
              <GeofenceMap lat={p.lat} lng={p.lng} radiusM={p.radiusM} label={t("mapLabel")} readOnly />
              <p className="mt-2 text-xs text-ink-500 tabular">
                <bdi dir="ltr">
                  {p.lat}, {p.lng}
                </bdi>{" "}
                · {t("meters", { n: p.radiusM })}
              </p>
            </>
          ) : (
            <p className="text-sm text-warning-700">{t("noGeofence")}</p>
          )}
        </Card>

        {p.milestones.length ? (
          <Card className="overflow-clip p-0 md:p-0">
            <h2 className="px-4 pt-4 pb-3 font-medium text-ink-900">{t("milestones")}</h2>
            <Table stack caption={t("milestones")}>
              <THead>
                <tr>
                  <Th>{t("milestone")}</Th>
                  <Th numeric>{t("percent")}</Th>
                  <Th numeric>{t("amount")}</Th>
                </tr>
              </THead>
              <TBody>
                {p.milestones.map((m) => (
                  <Tr key={m.id}>
                    <Td lead>{m.label}</Td>
                    <Td numeric className="tabular" label={t("percent")}>
                      {m.percent ? formatPct(m.percent) : "—"}
                    </Td>
                    <Td numeric label={t("amount")}>
                      <MoneyText value={m.amount} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
        ) : null}
      </div>

      {canManage ? <EditSheet p={p} open={editing} onOpenChange={setEditing} regions={regions} /> : null}
      {moving ? <StatusDialog projectId={p.id} to={moving} onClose={() => setMoving(null)} /> : null}
      {cancelling ? <CancelDialog projectId={p.id} onClose={() => setCancelling(false)} /> : null}
      {linking ? <LinkPlanDialog projectId={p.id} versions={myVersions} onClose={() => setLinking(false)} /> : null}
    </div>
  );
}

function Row({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "max-sm:col-span-full" : undefined}>
      <dt className="text-ink-500">{label}</dt>
      <dd className="mt-0.5 text-ink-900">{value}</dd>
    </div>
  );
}

function EditSheet({
  p,
  open,
  onOpenChange,
  regions,
}: {
  p: ProjectDto;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  regions: { id: string; nameAr: string }[];
}) {
  const t = useTranslations("projects.overview");
  const tp = useTranslations("projects");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error, setError } = useActionRunner();
  const [f, setF] = useState({
    name: p.name,
    address: p.address ?? "",
    regionId: p.region?.id ?? "",
    lat: p.lat ?? "",
    lng: p.lng ?? "",
    radiusM: String(p.radiusM),
    startDate: p.startDate ?? "",
    plannedEndDate: p.plannedEndDate ?? "",
  });
  const set =
    (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(
      () =>
        updateProjectAction({
          projectId: p.id,
          name: f.name,
          address: f.address || null,
          regionId: f.regionId || null,
          lat: f.lat || null,
          lng: f.lng || null,
          radiusM: Number(f.radiusM),
          startDate: f.startDate || null,
          plannedEndDate: f.plannedEndDate || null,
        }),
      () => {
        toast.success(t("saved"));
        onOpenChange(false);
        router.refresh();
      },
      { inline: true },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent closeLabel={tc("close")}>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t("edit")}</SheetTitle>
            <SheetDescription>{t("mapHint")}</SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4">
            <Field id="pe-name" label={tp("name")}>
              <Input id="pe-name" required minLength={2} maxLength={200} value={f.name} onChange={set("name")} />
            </Field>
            <Field id="pe-address" label={tp("address")}>
              <Textarea id="pe-address" rows={2} value={f.address} onChange={set("address")} maxLength={500} />
            </Field>
            <Field id="pe-region" label={tp("region")}>
              <NativeSelect id="pe-region" value={f.regionId} onChange={set("regionId")}>
                <option value="">—</option>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <GeofencePicker value={f} onChange={(patch) => setF((x) => ({ ...x, ...patch }))} />
            <div className="phone-pair gap-3 sm:grid-cols-2">
              <Field id="pe-start" label={tp("startDate")}>
                <DateInput id="pe-start" value={f.startDate} onValueChange={(v) => setF({ ...f, startDate: v })} />
              </Field>
              <Field id="pe-end" label={tp("plannedEndDate")}>
                <DateInput
                  id="pe-end"
                  value={f.plannedEndDate}
                  onValueChange={(v) => setF({ ...f, plannedEndDate: v })}
                />
              </Field>
            </div>
            <InlineError error={error} />
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {tc("save")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function StatusDialog({ projectId, to, onClose }: { projectId: string; to: string; onClose: () => void }) {
  const t = useTranslations("projects.overview");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [note, setNote] = useState("");
  const action = t(`moveTo.${to}`);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{action}</DialogTitle>
        <DialogDescription>{t("moveConfirm", { action })}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => setProjectStatusAction({ projectId, to: to as "ACTIVE", note: note || null }),
              () => {
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="st-note" label={t("statusNote")}>
            <Textarea id="st-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {action}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useTranslations("projects.overview");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("cancelProject")}</DialogTitle>
        <DialogDescription>{t("cancelDescription")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => cancelProjectAction({ projectId, reason }),
              () => {
                toast.success(t("cancelledToast"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="cx-reason" label={t("cancelReason")}>
            <Textarea
              id="cx-reason"
              rows={3}
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("back")}
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              {t("cancelProject")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LinkPlanDialog({
  projectId,
  versions,
  onClose,
}: {
  projectId: string;
  versions: { versionId: string; label: string }[];
  onClose: () => void;
}) {
  const t = useTranslations("projects.overview");
  const tn = useTranslations("projects.newDialog");
  const tc = useTranslations("common");
  const router = useRouter();
  const { run, pending, error } = useActionRunner();
  const [versionId, setVersionId] = useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent closeLabel={tc("close")}>
        <DialogTitle>{t("linkPlan")}</DialogTitle>
        <DialogDescription>{tn("description")}</DialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => linkPlanAction({ projectId, versionId }),
              () => {
                toast.success(t("linked"));
                onClose();
                router.refresh();
              },
              { inline: true },
            );
          }}
        >
          <Field id="lp-version" label={tn("version")}>
            <NativeSelect id="lp-version" required value={versionId} onChange={(e) => setVersionId(e.target.value)}>
              <option value="">{tn("chooseVersion")}</option>
              {versions.map((v) => (
                <option key={v.versionId} value={v.versionId}>
                  {v.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <InlineError error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("linkPlan")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
