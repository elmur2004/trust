import "server-only";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import path from "node:path";

/** Storage abstraction: local disk now, S3/R2 later without touching callers. */
export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  /** Internal path nginx serves via X-Accel-Redirect. */
  internalUrl(key: string): string;
}

/** Resolve `key` under `root`, refusing anything that escapes it (`..`, absolute paths, sibling prefixes). */
export function resolveKey(root: string, key: string): string {
  const base = path.resolve(root);
  if (!key || path.isAbsolute(key) || key.includes("\0")) throw new Error("Invalid storage key");
  const p = path.resolve(base, key);
  if (p === base || !p.startsWith(base + path.sep)) throw new Error("Invalid storage key");
  return p;
}

export class LocalDiskDriver implements StorageDriver {
  constructor(private root = process.env.MEDIA_ROOT ?? "./.data/media") {}
  private abs(key: string) {
    return resolveKey(this.root, key);
  }
  async put(key: string, data: Buffer) {
    const p = this.abs(key);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, data);
  }
  get(key: string) {
    return readFile(this.abs(key));
  }
  remove(key: string) {
    return unlink(this.abs(key));
  }
  internalUrl(key: string) {
    this.abs(key); // validate
    return `/protected-media/${key.split(path.sep).join("/")}`;
  }
}

export const storage: StorageDriver = new LocalDiskDriver();
