import { requirePermission } from "@/lib/auth/session";
import { FingerprintImport } from "@/modules/attendance/components/staff";

export default async function FingerprintPage() {
  await requirePermission("attendance.importFingerprint");
  return <FingerprintImport />;
}
