import { requirePermission } from "@/lib/auth/session";
import { FingerprintImport } from "@/modules/attendance/components/fingerprint-import";
import { titleFrom } from "@/lib/i18n/metadata";

export const generateMetadata = titleFrom("titles", "fingerprint");

export default async function FingerprintPage() {
  await requirePermission("attendance.importFingerprint");
  return <FingerprintImport />;
}
