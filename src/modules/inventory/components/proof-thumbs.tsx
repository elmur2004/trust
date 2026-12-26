/** A movement's photo and signature as small pictures that open full size. */
import { useTranslations } from "next-intl";

export function ProofThumbs({
  photoIds,
  signatureId,
  name,
}: {
  photoIds: string[];
  signatureId: string | null;
  /** What the movement was of, for people who can't see the picture. */
  name: string;
}) {
  const t = useTranslations("stock");
  if (!photoIds.length && !signatureId) return null;
  const files = [
    ...photoIds.map((id) => ({ id, alt: t("photo", { name }), fit: "object-cover" })),
    ...(signatureId
      ? [{ id: signatureId, alt: t("signatureImage", { name }), fit: "object-contain bg-white ring-1 ring-ink-200" }]
      : []),
  ];
  return (
    <span className="relative z-10 mt-1 flex flex-wrap gap-2">
      {files.map((f) => (
        <a key={f.id} href={`/api/media/${f.id}`} target="_blank" rel="noreferrer" className="rounded-lg">
          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated media route */}
          <img src={`/api/media/${f.id}?thumb=1`} alt={f.alt} className={`size-12 rounded-lg ${f.fit}`} />
        </a>
      ))}
    </span>
  );
}
