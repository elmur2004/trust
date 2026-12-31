/**
 * Puts the pictures of an estimate into its document: read from storage, cropped to the frame they are printed in and
 * written as JPEG (which a PDF keeps as it is; WebP would be unpacked and weigh ten times as much).
 */
import sharp from "sharp";
import { storage } from "@/lib/storage";
import type { EstimatePdfData } from "@/modules/estimates/pdf-data";

/** An A4 sheet at 150 dots to the inch, and a frame of 88 × 42 mm at 300. */
const COVER = { width: 1754, height: 1240 };
const FRAME = { width: 1040, height: 496 };

async function embed(key: string, frame: { width: number; height: number }) {
  try {
    const jpeg = await sharp(await storage.get(key))
      .resize({ ...frame, fit: "cover", position: "attention", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch (e) {
    // the document is worth more than one picture of it
    console.error("estimate picture left out", key, e);
    return null;
  }
}

export async function withPhotos(d: EstimatePdfData): Promise<EstimatePdfData> {
  const sections = await Promise.all(
    d.sections.map(async (s) => ({
      ...s,
      photos: (await Promise.all(s.photos.map(async (p) => ({ ...p, src: await embed(p.src, FRAME) })))).flatMap((p) =>
        p.src ? [{ ...p, src: p.src }] : [],
      ),
    })),
  );
  return { ...d, sections, cover: d.cover && (await embed(d.cover, COVER)) };
}
