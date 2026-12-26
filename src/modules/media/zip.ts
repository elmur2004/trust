/**
 * Streamed ZIP of photos (docs/modules/10-chat-media.md "Mass download"): WebP files are already compressed, so
 * entries are stored (level 0) and the archive streams straight to the response — nothing is buffered in memory.
 */
import "server-only";
import { Readable } from "node:stream";

interface ZipLike extends NodeJS.ReadableStream {
  append(source: Buffer, data: { name: string; date?: Date }): this;
  finalize(): Promise<void>;
  abort(): this;
  on(event: "error" | "warning", listener: (err: Error) => void): this;
}

export interface ZipEntry {
  name: string;
  date?: Date;
  load: () => Promise<Buffer>;
}

/** A web ReadableStream of the ZIP; entries are loaded one at a time while the client downloads. */
export async function zipStream(entries: ZipEntry[]): Promise<ReadableStream<Uint8Array>> {
  // archiver 8 is ESM with class exports; its published types still describe the v6 factory
  const { ZipArchive } = (await import("archiver")) as unknown as { ZipArchive: new (o: object) => ZipLike };
  const zip = new ZipArchive({ zlib: { level: 0 }, forceZip64: false });
  zip.on("warning", () => undefined);
  void (async () => {
    try {
      for (const e of entries) zip.append(await e.load(), { name: e.name, date: e.date });
      await zip.finalize();
    } catch {
      zip.abort();
    }
  })();
  return Readable.toWeb(zip as unknown as Readable) as unknown as ReadableStream<Uint8Array>;
}

/** Safe, unique entry names: `<prefix>-<yyyy-mm-dd>-<n>.webp`. */
export function entryNames(prefix: string, items: { takenAt: Date | null }[], from = 0) {
  const clean = prefix.replace(/[^0-9A-Za-z_-]/g, "") || "photos";
  return items.map(
    (m, k) =>
      `${clean}-${(m.takenAt ?? new Date(0)).toISOString().slice(0, 10)}-${String(from + k + 1).padStart(3, "0")}.webp`,
  );
}
