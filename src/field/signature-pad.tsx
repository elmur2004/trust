"use client";
/**
 * In-app signature: drawn with a finger (or a mouse) on a canvas and handed to the form as a PNG. Pointer coordinates
 * are taken from the canvas box, so the page direction does not matter.
 */
import { Eraser } from "lucide-react";
import { useTranslations } from "next-intl";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function SignaturePad({ label, onChange }: { label: string; onChange: (png: Blob | null) => void }) {
  const t = useTranslations("fieldStore");
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const length = useRef(0);
  const last = useRef({ x: 0, y: 0 });
  const [signed, setSigned] = useState(false);

  const blank = () => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    const scale = c.width / (c.clientWidth || c.width);
    g.scale(scale, scale);
    g.strokeStyle = "#111";
    g.lineWidth = 2.5;
    g.lineCap = "round";
    g.lineJoin = "round";
  };

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round((c.clientWidth || 320) * dpr);
    c.height = Math.round((c.clientHeight || 160) * dpr);
    blank();
  }, []);

  const at = (e: ReactPointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const line = (to: { x: number; y: number }) => {
    const g = canvas.current!.getContext("2d")!;
    g.beginPath();
    g.moveTo(last.current.x, last.current.y);
    g.lineTo(to.x, to.y);
    g.stroke();
    length.current += Math.hypot(to.x - last.current.x, to.y - last.current.y);
    last.current = to;
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    // a tap or a slip of the thumb is not a signature
    if (length.current < 40) return;
    setSigned(true);
    canvas.current!.toBlob((b) => b && onChange(b), "image/png");
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-ink-700">{label}</p>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className="h-40 w-full touch-none rounded-xl border border-ink-200 bg-surface"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          last.current = at(e);
        }}
        onPointerMove={(e) => drawing.current && line(at(e))}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-ink-500" role="status">
          {signed ? t("signed") : t("signHint")}
        </p>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          onClick={() => {
            blank();
            length.current = 0;
            setSigned(false);
            onChange(null);
          }}
        >
          <Eraser aria-hidden />
          {t("signClear")}
        </Button>
      </div>
    </div>
  );
}
