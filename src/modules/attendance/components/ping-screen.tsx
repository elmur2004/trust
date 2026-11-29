"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/skeleton";
import { AttendanceFlow } from "./attendance-flow";

const timeFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeStyle: "short", timeZone: "Africa/Cairo" });

export function PingScreen({
  ping,
}: {
  ping: {
    pingId: string;
    status: string;
    okUntil: string | null;
    lateUntil: string | null;
    project: { id: string; name: string; code: string };
  };
}) {
  const t = useTranslations("field.attendance");
  const [result, setResult] = useState<string | null>(null);
  if (ping.status !== "SENT" || result)
    return (
      <Card className="space-y-3 text-center">
        <p className="font-medium text-ink-900">{t(`pingStatus.${result ?? ping.status}`)}</p>
        <Button asChild size="lg" className="h-14 w-full text-base">
          <Link href="/field">{t("backToday")}</Link>
        </Button>
      </Card>
    );
  return (
    <Card className="space-y-3">
      <p className="text-ink-900">{ping.project.name}</p>
      {ping.okUntil ? (
        <p className="text-sm text-ink-500">{t("pingUntil", { time: timeFmt.format(new Date(ping.okUntil)) })}</p>
      ) : null}
      <AttendanceFlow
        kind="PING"
        projectId={ping.project.id}
        projectCode={ping.project.code}
        pingId={ping.pingId}
        onDone={(r) => setResult(r.pingStatus ?? "OK")}
      />
    </Card>
  );
}
