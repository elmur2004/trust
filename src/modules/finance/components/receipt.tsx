"use client";
import { FileText } from "lucide-react";
import { useTranslations } from "next-intl";

export interface Receipt {
  id: string;
  image: boolean;
  name: string | null;
}

/** A payment's receipt: the photo's thumbnail, or the file, opening in a new tab. */
export function ReceiptLink({ receipt }: { receipt: Receipt }) {
  const t = useTranslations("payments");
  return (
    <a
      href={`/api/media/${receipt.id}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 min-w-11 items-center gap-2 rounded-xl text-sm text-ink-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-gold-500"
    >
      {receipt.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- authenticated media route
        <img
          src={`/api/media/${receipt.id}?thumb=1`}
          alt={t("receipt")}
          loading="lazy"
          className="size-11 rounded-lg object-cover"
        />
      ) : (
        <>
          <FileText aria-hidden className="size-4 text-ink-500" />
          {t("receipt")}
        </>
      )}
    </a>
  );
}
