"use client";
import { Direction } from "radix-ui";
import { Toaster } from "sonner";

/** Radix needs the direction for menus/popovers. Toasts sit top-center so they never cover the field bottom nav. */
export function Providers({ dir, children }: { dir: "rtl" | "ltr"; children: React.ReactNode }) {
  return (
    <Direction.Provider dir={dir}>
      {children}
      <Toaster dir={dir} position="top-center" toastOptions={{ className: "font-sans rounded-panel" }} />
    </Direction.Provider>
  );
}
