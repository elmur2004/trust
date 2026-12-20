"use client";
import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Input } from "@/components/ui/input";

/** Password field with a "show what I typed" button: one-time passwords are dictated over the phone and typed on site. */
export function PasswordInput(props: Omit<React.ComponentProps<typeof Input>, "type" | "dir">) {
  const t = useTranslations("common");
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      {/* ps/pe follow the input's own ltr; the rtl: variants follow the page, so the gap stays under the eye button */}
      <Input {...props} type={shown ? "text" : "password"} dir="ltr" className="ps-4 pe-12 rtl:ps-12 rtl:pe-4" />
      <button
        type="button"
        aria-pressed={shown}
        aria-label={t("showTyped")}
        onClick={() => setShown((v) => !v)}
        className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-control text-ink-500 hover:text-ink-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500"
      >
        {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}
