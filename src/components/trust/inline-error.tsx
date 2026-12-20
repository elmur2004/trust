"use client";

/** The save button of a long form stays in view while its fields scroll, so the message has to come into view itself. */
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

export function InlineError({ error }: { error: string | null | undefined }) {
  return error ? (
    <p
      key={error}
      ref={reveal}
      role="alert"
      className="scroll-mb-4 rounded-control bg-danger-50 px-4 py-3 text-sm text-danger-600"
    >
      {error}
    </p>
  ) : null;
}
