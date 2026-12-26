/** Addresses and sizes the photo screens share. Pure: used by server pages and client components. */

/** Photos shown before "show older" is asked for. */
export const GALLERY_PAGE = 120;
/** A selection travels in the address: more ids than this would pass nginx's request-line limit. */
const MAX_IDS_PER_LINK = 200;

/** `?n=` of a gallery page: at least one page, and no upper cap. */
export function pageSize(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > GALLERY_PAGE ? n : GALLERY_PAGE;
}

/** The ZIP download as one link, or numbered parts of at most `max` photos (`media.zipMaxFiles`). */
export function zipLinks(projectId: string, o: { max: number; total?: number; ids?: string[] }) {
  const base = `/api/media/zip?projectId=${projectId}`;
  if (o.ids) {
    const size = Math.max(1, Math.min(o.max, MAX_IDS_PER_LINK));
    const ids = o.ids;
    return Array.from({ length: Math.ceil(ids.length / size) }, (_, k) => ({
      href: `${base}&ids=${ids.slice(k * size, (k + 1) * size).join(",")}`,
      part: k + 1,
    }));
  }
  const parts = Math.ceil((o.total ?? 0) / Math.max(1, o.max));
  return Array.from({ length: parts }, (_, k) => ({
    href: parts === 1 ? base : `${base}&part=${k + 1}`,
    part: k + 1,
  }));
}
