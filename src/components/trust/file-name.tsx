/**
 * A file's name on a page of any direction. The ending stands a little apart: in "حصر دور 3.xlsx" it would otherwise be
 * drawn as a part of the number.
 */
export function FileName({ name }: { name: string }) {
  const dot = name.lastIndexOf(".");
  if (dot < 1) return <bdi>{name}</bdi>;
  return (
    <bdi>
      {name.slice(0, dot)}
      <span className="ms-1 text-ink-500">
        <bdi dir="ltr">{name.slice(dot)}</bdi>
      </span>
    </bdi>
  );
}
