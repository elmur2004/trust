/**
 * Line drawing of a small apartment plan with its dimension lines: the product's ornament, used on the sign-in panel.
 * Decorative only. Walls are cream, openings and dimensions are gold.
 */
export function PlanDrawing({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 480 400" fill="none" className={className} aria-hidden>
      <g stroke="var(--cream)" strokeWidth="5" strokeLinejoin="miter">
        <path d="M70 70h150M280 70h130v110M410 240v90H250M190 330H70V210M70 160V70" />
      </g>
      <g stroke="var(--cream)" strokeWidth="3" opacity="0.75">
        <path d="M230 70v86M230 206v34h-60M120 240H70M290 330v-70h36M372 260h38" />
      </g>
      <g stroke="var(--gold-400)" strokeWidth="1.25">
        <path d="M230 206a50 50 0 0 1 50-50M230 156h50" />
        <path d="M120 240a50 50 0 0 1 50 50M170 240v50" />
        <path d="M326 260a46 46 0 0 1 46-46M372 260v-46" />
        <path d="M220 66v8M280 66v8M220 70h60M410 180h0M406 180h8M406 240h8M410 180v60M190 326v8M250 326v8M190 330h60" />
        <path d="M66 160h8M66 210h8M70 160v50" />
      </g>
      <g stroke="var(--gold-500)" strokeWidth="1">
        <path d="M70 34h340M70 27v14M230 27v14M410 27v14" />
        <path d="M446 70v260M439 70h14M439 250h14M439 330h14" />
        <path d="M70 366h340M70 359v14M290 359v14M410 359v14" />
        <path d="M70 46v12M410 46v12M422 70h10M422 330h10" opacity="0.5" />
      </g>
    </svg>
  );
}
