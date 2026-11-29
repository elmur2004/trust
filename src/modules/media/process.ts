/**
 * Image processing with sharp (docs/modules/10-chat-media.md "Media"): normalise to WebP (max 2560 px, EXIF
 * stripped, orientation applied), a 400 px thumbnail, and a 64-bit difference hash for near-duplicate detection.
 */
import "server-only";
import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const ACCEPTED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"] as const;

export interface ProcessedImage {
  original: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  pHash: string;
}

/** dHash: 9×8 grayscale, each bit = left pixel brighter than its right neighbour → 16 hex chars. */
export async function dHash(input: Buffer): Promise<string> {
  const px = await sharp(input).rotate().grayscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x]! > px[y * 9 + x + 1]! ? "1" : "0";
  let hex = "";
  for (let k = 0; k < 64; k += 4) hex += parseInt(bits.slice(k, k + 4), 2).toString(16);
  return hex;
}

export { hamming } from "./hash";

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const img = sharp(input, { failOn: "error" }).rotate();
  const meta = await img.metadata();
  if (!meta.width || !meta.height) throw new Error("NOT_AN_IMAGE");
  const original = await img
    .clone()
    .resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const thumb = await img.clone().resize({ width: 400, height: 400, fit: "inside" }).webp({ quality: 70 }).toBuffer();
  return {
    original: original.data,
    thumb,
    width: original.info.width,
    height: original.info.height,
    pHash: await dHash(input),
  };
}

let markCache: Buffer | null = null;
async function brandMark(): Promise<Buffer> {
  if (!markCache) {
    const { readFile } = await import("node:fs/promises");
    const path = await import("node:path");
    markCache = await readFile(path.join(process.cwd(), "public", "brand", "trust-mark.png"));
  }
  return markCache;
}

/**
 * Client copy of a photo (docs/modules/10-chat-media.md): the TRUST mark and the capture date in a corner band,
 * WebP without metadata. Generated lazily on first client read and cached by the caller.
 */
export async function watermarkImage(original: Buffer, dateText: string): Promise<Buffer> {
  const base = sharp(original).rotate();
  const meta = await base.metadata();
  const w = meta.width ?? 1600;
  const h = meta.height ?? 1200;
  // small images get a proportionally small mark (the band never exceeds a third of the height)
  const markW = Math.max(8, Math.min(Math.round(Math.min(w, h) * 0.12), Math.floor(h / 4)));
  const mark = await sharp(await brandMark())
    .resize({ width: markW, height: markW, fit: "inside" })
    .ensureAlpha(0.85)
    .png()
    .toBuffer();
  const markMeta = await sharp(mark).metadata();
  const band = Math.min(Math.floor(h / 3), Math.round((markMeta.height ?? markW) + markW * 0.3));
  const font = Math.max(6, Math.round(band * 0.32));
  const safe = dateText.replace(/[^0-9A-Za-z\-/ :·]/g, "");
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${band}">` +
      `<rect width="100%" height="100%" fill="rgba(0,0,0,0.35)"/>` +
      `<text x="${markW * 1.3 + 16}" y="${band / 2}" dominant-baseline="middle" font-family="sans-serif" ` +
      `font-size="${font}" fill="#ffffff" letter-spacing="2">TRUST · ${safe}</text></svg>`,
  );
  return base
    .composite([
      { input: svg, top: h - band, left: 0 },
      {
        input: mark,
        top: Math.max(0, h - band + Math.round((band - (markMeta.height ?? markW)) / 2)),
        left: Math.min(12, Math.max(0, w - markW)),
      },
    ])
    .webp({ quality: 80 })
    .toBuffer();
}
