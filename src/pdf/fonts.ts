/**
 * Arabic fonts embedded in every PDF as base64 @font-face (never a CDN, never file:// URLs: Chromium in Docker
 * may not reach them). Files live in public/fonts (OFL). Read once per process.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const FONT_DIR = process.env.PDF_FONT_DIR ?? path.join(process.cwd(), "public", "fonts");

const FACES: { family: string; file: string; weight: string }[] = [
  { family: "Alexandria", file: "Alexandria-Variable.ttf", weight: "100 900" },
  { family: "IBM Plex Sans Arabic", file: "IBMPlexSansArabic-Regular.ttf", weight: "400" },
  { family: "IBM Plex Sans Arabic", file: "IBMPlexSansArabic-Medium.ttf", weight: "500" },
  { family: "IBM Plex Sans Arabic", file: "IBMPlexSansArabic-SemiBold.ttf", weight: "600" },
  { family: "IBM Plex Sans Arabic", file: "IBMPlexSansArabic-Bold.ttf", weight: "700" },
];

let cached: string | null = null;

export function fontFaceCss(): string {
  if (cached) return cached;
  cached = FACES.map((f) => {
    const b64 = readFileSync(path.join(FONT_DIR, f.file)).toString("base64");
    return `@font-face{font-family:"${f.family}";src:url(data:font/ttf;base64,${b64}) format("truetype");font-weight:${f.weight};font-style:normal;font-display:block;}`;
  }).join("\n");
  return cached;
}

let logo: string | null = null;
/** The TRUST mark as a data URL (PNG until the owner sends the vector logo). */
export function logoDataUrl(): string {
  logo ??= `data:image/png;base64,${readFileSync(path.join(process.cwd(), "public", "brand", "trust-mark.png")).toString("base64")}`;
  return logo;
}
