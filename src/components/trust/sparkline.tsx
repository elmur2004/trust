import { D } from "@/lib/money";

/**
 * Tiny price-history line (ink). Time axis keeps left → right in RTL too (design system §7). Values arrive as
 * decimal strings; only relative positions are drawn, so converting to a plot coordinate here is display-only.
 */
export function Sparkline({
  values,
  label,
  width = 72,
  height = 24,
}: {
  values: string[];
  label: string;
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return <span className="text-xs text-ink-400">—</span>;
  const ds = values.map((v) => D(v));
  const min = ds.reduce((a, b) => (b.lt(a) ? b : a));
  const max = ds.reduce((a, b) => (b.gt(a) ? b : a));
  const span = max.minus(min);
  const pts = ds.map((d, i) => {
    const x = (i / (ds.length - 1)) * (width - 2) + 1;
    const y = span.isZero()
      ? height / 2
      : height -
        1 -
        d
          .minus(min)
          .div(span)
          .times(height - 2)
          .toNumber();
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const rising = ds[ds.length - 1]!.gt(ds[0]!);
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className="inline-block"
    >
      <polyline
        points={pts.join(" ")}
        fill="none"
        stroke={rising ? "var(--ink-950)" : "var(--gold-500)"}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
