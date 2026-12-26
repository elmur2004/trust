"use client";
/** Notifications on this phone, tied to its registered device (revoking the device turns them off too). */
import { EnablePush } from "@/components/push/enable-push";
import { ensureDeviceId } from "./device";

export function FieldPush() {
  return <EnablePush deviceId={ensureDeviceId} />;
}
