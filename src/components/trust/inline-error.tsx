export function InlineError({ error }: { error: string | null | undefined }) {
  return error ? (
    <p role="alert" className="rounded-control bg-danger-50 px-4 py-3 text-sm text-danger-600">
      {error}
    </p>
  ) : null;
}
