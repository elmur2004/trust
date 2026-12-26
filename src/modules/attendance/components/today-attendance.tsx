"use client";
import { LogIn, LogOut, MapPin, RotateCcw, Sun } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DateText } from "@/components/trust/date-text";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, Skeleton } from "@/components/ui/skeleton";
import { readKept, useCachedRead } from "@/field/cache";
import { quickFix } from "@/field/device";
import { KeptNotice, useRefusalText } from "@/field/kept-notice";
import { keepPages } from "@/field/pages";
import { useOnline } from "@/field/use-online";
import { todayView } from "@/field/views";
import type { FieldToday } from "../repo";
import { AttendanceFlow, type FlowKind } from "./attendance-flow";

const TODAY = "/api/v1/field/attendance/today";

/** Today's attendance card: pending ping first, then the open session or check-in (nearest site first). */
export function TodayAttendance({ userId }: { userId: string }) {
  const t = useTranslations("field.attendance");
  const tc = useTranslations("common");
  const locale = useLocale();
  const refusal = useRefusalText();
  const timeFmt = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", {
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  });
  const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);
  const [tick, setTick] = useState(0);
  // shown at once, re-sorted when (and if) a quick position arrives; kept on the phone for opening without signal
  const read = useCachedRead<FieldToday>(
    `today:${userId}`,
    near ? `${TODAY}?lat=${near.lat}&lng=${near.lng}` : TODAY,
    tick,
  );
  const online = useOnline();
  useEffect(() => {
    let live = true;
    void quickFix().then((n) => live && n && setNear(n));
    return () => {
      live = false;
    };
  }, []);
  const [flow, setFlow] = useState<{
    kind: FlowKind;
    projectId: string;
    projectCode: string;
    projectName: string;
  } | null>(null);
  const [picking, setPicking] = useState(false);

  const view = read.data ? todayView(read.data, read.kept || !online) : null;
  const data = view?.data ?? null;
  const fresh = !!read.data && !read.kept && online;
  const site = read.data?.open?.project.id;

  // while there is signal, keep what the other screens need to open without it
  useEffect(() => {
    if (!fresh) return;
    const none = () => undefined;
    void readKept(`tasks:${userId}`, "/api/v1/field/tasks/today", none);
    void readKept(`custody:${userId}`, "/api/v1/field/custody", none);
    if (site) void readKept(`report:${userId}:${site}:today`, `/api/v1/field/reports/draft?projectId=${site}`, none);
    const report = site ? [`/field/report?projectId=${site}`] : [];
    void keepPages(["/field", "/field/tasks", "/field/custody", "/field/morning", ...report]);
  }, [fresh, site, userId]);

  if (!data && !read.error) return <Skeleton className="h-36 w-full rounded-card" />;
  if (!data)
    return (
      <Card className="space-y-3">
        <InlineError
          error={
            read.error?.code === "OFFLINE"
              ? t("errors.OFFLINE")
              : read.error
                ? refusal(read.error)
                : t("errors.GENERIC")
          }
        />
        <Button size="lg" variant="secondary" className="h-12 w-full" onClick={read.retry}>
          <RotateCcw aria-hidden className="rtl:-scale-x-100" />
          {tc("retry")}
        </Button>
        <Button asChild variant="secondary" className="h-12 w-full">
          <Link href="/field/morning">{t("morningPost")}</Link>
        </Button>
      </Card>
    );
  // checking in and out and confirming the location are decided by the server there and then
  const cannotAttend = !online || view!.stale;

  const start = (kind: FlowKind, site: { id: string; code: string; name: string }) =>
    setFlow({ kind, projectId: site.id, projectCode: site.code, projectName: site.name });

  return (
    <div className="space-y-3">
      <KeptNotice read={read} />
      {view!.stale ? (
        <p className="text-sm text-ink-700">
          {t("otherDay")} <DateText value={data.today} />
        </p>
      ) : null}
      {cannotAttend ? (
        <p role="status" className="text-sm text-warning-700">
          {t("needsNet")}
        </p>
      ) : null}
      {data.ping ? (
        <Card className="border-2 border-gold-500">
          <p className="font-medium text-ink-900">{t("pingTitle")}</p>
          <p className="text-sm text-ink-700">
            {t("pingBefore")}{" "}
            <bdi dir="ltr" className="tabular">
              {timeFmt.format(new Date(data.ping.okUntil))}
            </bdi>
          </p>
          {cannotAttend ? (
            <Button size="lg" className="mt-3 h-14 w-full text-base" disabled>
              <MapPin aria-hidden />
              {t("pingAnswer")}
            </Button>
          ) : (
            <Button asChild size="lg" className="mt-3 h-14 w-full text-base">
              <Link href={`/field/ping/${data.ping.pingId}`}>
                <MapPin aria-hidden />
                {t("pingAnswer")}
              </Link>
            </Button>
          )}
        </Card>
      ) : null}

      {data.open ? (
        <Card className="bg-ink-950 text-cream">
          <p className="text-sm text-gold-200">{t("onSite")}</p>
          <p className="mt-1 text-lg font-medium">{data.open.project.name}</p>
          <p className="text-sm text-gold-200">
            {t("sinceLabel")}{" "}
            <bdi dir="ltr" className="tabular">
              {timeFmt.format(new Date(data.open.checkInAt))}
            </bdi>
          </p>
          {data.reportDue ? (
            <Button asChild size="lg" variant="gold" className="mt-3 h-14 w-full text-base">
              <Link href={`/field/report?projectId=${data.open.project.id}`}>{t("writeReport")}</Link>
            </Button>
          ) : null}
          <Button
            size="lg"
            variant={data.reportDue ? "secondary" : "gold"}
            className={data.reportDue ? "mt-2 h-12 w-full" : "mt-3 h-14 w-full text-base"}
            onClick={() => start("CHECK_OUT", data.open!.project)}
            disabled={cannotAttend}
          >
            <LogOut aria-hidden className="rtl:-scale-x-100" />
            {t("checkOut")}
          </Button>
        </Card>
      ) : (
        <Card className="bg-ink-950 text-cream">
          {data.sites.length === 0 ? (
            <p className="text-sm text-gold-200">{t("noSites")}</p>
          ) : (
            <>
              <Button
                size="lg"
                variant="gold"
                className="h-14 w-full text-base"
                onClick={() => (data.sites.length === 1 ? start("CHECK_IN", data.sites[0]!) : setPicking(true))}
                disabled={cannotAttend}
              >
                <LogIn aria-hidden className="rtl:-scale-x-100" />
                {t("checkIn")}
              </Button>
              <p className="mt-2 text-center text-sm text-gold-200">
                {data.sites.length === 1 ? data.sites[0]!.name : t("pickSiteHint")}
              </p>
            </>
          )}
        </Card>
      )}

      {data.morning.open && data.sites.some((s) => s.mayPostMorning && !s.morning) ? (
        <Card className="flex flex-wrap items-center gap-3">
          <Sun aria-hidden className="size-5 shrink-0 text-gold-700" />
          <p className="min-w-0 flex-1 basis-24 text-sm text-ink-700">
            {t("morningHintLabel")}{" "}
            <bdi dir="ltr" className="tabular">
              {data.morning.from}–{data.morning.to}
            </bdi>
          </p>
          <Button asChild className="min-h-12">
            <Link href="/field/morning">{t("morningPost")}</Link>
          </Button>
        </Card>
      ) : null}

      <Sheet open={picking} onOpenChange={setPicking}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{t("pickSite")}</SheetTitle>
            <SheetDescription>{t("pickSiteHint")}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <ul className="space-y-2">
              {data.sites.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicking(false);
                      start("CHECK_IN", s);
                    }}
                    className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-ink-200 p-3 text-start hover:border-ink-950"
                  >
                    <MapPin aria-hidden className="size-5 text-gold-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-ink-900">{s.name}</span>
                      <span className="block text-sm text-ink-500">{s.address ?? s.code}</span>
                    </span>
                    {s.near ? <span className="text-sm text-ink-500">{t(`near.${s.near}`)}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </SheetBody>
        </SheetContent>
      </Sheet>

      <Sheet open={!!flow} onOpenChange={(v) => !v && setFlow(null)}>
        <SheetContent closeLabel={tc("close")}>
          <SheetHeader>
            <SheetTitle>{flow ? t(flow.kind === "CHECK_IN" ? "checkIn" : "checkOut") : ""}</SheetTitle>
            <SheetDescription>{flow?.projectName}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            {flow ? (
              <AttendanceFlow
                key={`${flow.kind}-${flow.projectId}`}
                kind={flow.kind}
                projectId={flow.projectId}
                projectCode={flow.projectCode}
                onDone={(r) => {
                  toast.success(
                    r.outcome === "FLAGGED"
                      ? t("doneFlagged")
                      : flow.kind === "CHECK_IN"
                        ? t("checkedIn")
                        : t("checkedOut"),
                  );
                  setFlow(null);
                  setTick((x) => x + 1);
                }}
              />
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}
