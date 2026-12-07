// Draws the club's logo for the site from the owner's files in assets/brand/ and writes the result
// to public/brand/. Nothing in public/brand/ is edited by hand: run again after replacing a source.
//   pnpm brand:build
//
// The sources have no transparency: silver on white (light theme) and silver on black (dark
// theme). The background is taken out by computing each pixel's opacity instead of cutting along
// an edge, so the metal keeps its highlights and soft shadows and the edges have no halo:
// - on black, a pixel is light added to black: opacity = its brightest channel, colour = colour /
//   opacity;
// - on white, a pixel is ink taken from white: opacity = 1 - its darkest channel, colour solved
//   from colour = ink * opacity + white * (1 - opacity).
// Laid back on its own background the result is the source pixel for pixel; on the theme's
// near-white or graphite it differs by the few percent the backgrounds differ.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

import {
  BRAND_DENSITIES,
  BRAND_ICON_BACKGROUND,
  BRAND_ICONS,
  BRAND_SIZE,
  BRAND_THEMES,
  type BrandTheme,
  type BrandVariant,
  brandSrc,
} from "../../src/lib/brand.ts";

const SOURCES: Record<BrandTheme, URL> = {
  light: new URL("../../assets/brand/logo-light.png", import.meta.url),
  dark: new URL("../../assets/brand/logo-dark.jpeg", import.meta.url),
};
const PUBLIC_DIR = new URL("../../public/", import.meta.url);
const OUT_DIR = new URL("brand/", PUBLIC_DIR);

/** The file behind a served address such as /brand/favicon.ico. */
function out(path: string): URL {
  return new URL(`.${path}`, PUBLIC_DIR);
}

// Below this opacity a pixel is paper grain or JPEG noise of the background, not the logo.
const NOISE_FLOOR = 0.035;
// A row or column belongs to the logo when some pixel in it is at least this opaque.
const INK = 0.1;

type Cutout = { data: Buffer; width: number; height: number };
type Box = { left: number; top: number; width: number; height: number };

async function cutOut(theme: BrandTheme): Promise<Cutout> {
  const { data, info } = await sharp(fileURLToPath(SOURCES[theme]))
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = info.width * info.height;
  const out = Buffer.alloc(pixels * 4);
  for (let p = 0; p < pixels; p++) {
    const rgb = [0, 1, 2].map((c) => data.readUInt8(p * 3 + c));
    const opacity =
      theme === "dark" ? Math.max(...rgb) / 255 : 1 - Math.min(...rgb) / 255;
    const kept = Math.min(
      1,
      Math.max(0, (opacity - NOISE_FLOOR) / (1 - NOISE_FLOOR)),
    );
    for (const [c, channel] of rgb.entries()) {
      const value =
        opacity === 0
          ? 0
          : theme === "dark"
            ? channel / opacity
            : 255 - (255 - channel) / opacity;
      out[p * 4 + c] = Math.round(Math.min(255, Math.max(0, value)));
    }
    out[p * 4 + 3] = Math.round(kept * 255);
  }
  return { data: out, width: info.width, height: info.height };
}

function rowInk(image: Cutout, y: number): number {
  let most = 0;
  for (let x = 0; x < image.width; x++) {
    most = Math.max(most, image.data.readUInt8((y * image.width + x) * 4 + 3));
  }
  return most / 255;
}

function columnInk(
  image: Cutout,
  x: number,
  top: number,
  bottom: number,
): number {
  let most = 0;
  for (let y = top; y < bottom; y++) {
    most = Math.max(most, image.data.readUInt8((y * image.width + x) * 4 + 3));
  }
  return most / 255;
}

/** The smallest box holding every inked pixel between two rows. */
function inkBox(image: Cutout, top: number, bottom: number): Box {
  let first = top;
  while (first < bottom && rowInk(image, first) < INK) first++;
  let last = bottom - 1;
  while (last > first && rowInk(image, last) < INK) last--;
  let left = 0;
  while (left < image.width && columnInk(image, left, first, last + 1) < INK)
    left++;
  let right = image.width - 1;
  while (right > left && columnInk(image, right, first, last + 1) < INK)
    right--;
  return {
    left,
    top: first,
    width: right - left + 1,
    height: last - first + 1,
  };
}

/**
 * Where the monogram ends and the lettering begins: the longest run of empty rows in the middle
 * band of the picture. Found, not hard-coded, so a redrawn source still splits right.
 */
function monogramBottom(image: Cutout): number {
  const from = Math.round(image.height * 0.4);
  const to = Math.round(image.height * 0.75);
  let best = { start: -1, length: 0 };
  let start = -1;
  for (let y = from; y <= to; y++) {
    const empty = y < to && rowInk(image, y) < INK;
    if (empty && start < 0) start = y;
    if (!empty && start >= 0) {
      if (y - start > best.length) best = { start, length: y - start };
      start = -1;
    }
  }
  if (best.length === 0)
    throw new Error("brand: no gap between monogram and lettering");
  return best.start;
}

function boxes(image: Cutout): Record<BrandVariant, Box> {
  return {
    full: inkBox(image, 0, image.height),
    mark: inkBox(image, 0, monogramBottom(image)),
  };
}

/** The logo inside a box, scaled to fit width x height and centred on transparency. */
function fitted(image: Cutout, box: Box, width: number, height: number) {
  return sharp(image.data, {
    raw: { width: image.width, height: image.height, channels: 4 },
  })
    .extract(box)
    .resize(width, height, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: "lanczos3",
    });
}

async function writePictures(
  image: Cutout,
  theme: BrandTheme,
  variant: BrandVariant,
  box: Box,
): Promise<string[]> {
  const lines: string[] = [];
  for (const density of BRAND_DENSITIES) {
    const width = BRAND_SIZE[variant].width * density;
    const height = BRAND_SIZE[variant].height * density;
    // One decoded copy per size; each format encodes it once.
    const png = await fitted(image, box, width, height).png().toBuffer();
    const files = {
      avif: await sharp(png).avif({ quality: 60, effort: 9 }).toBuffer(),
      webp: await sharp(png)
        .webp({
          quality: 82,
          alphaQuality: 90,
          effort: 6,
          smartSubsample: true,
        })
        .toBuffer(),
      png: await sharp(png).png({ compressionLevel: 9, effort: 10 }).toBuffer(),
    };
    for (const [format, bytes] of Object.entries(files)) {
      const path = brandSrc(
        variant,
        theme,
        density,
        format as keyof typeof files,
      );
      await writeFile(out(path), bytes);
    }
    lines.push(
      `${variant}-${theme}@${density}x avif ${(files.avif.length / 1024).toFixed(1)} KB`,
    );
  }
  return lines;
}

/** The mark centred on the graphite square: scale is the mark's share of the side. */
async function icon(
  image: Cutout,
  box: Box,
  size: number,
  scale: number,
): Promise<Buffer> {
  const inner = Math.round(size * scale);
  const mark = await fitted(image, box, inner, inner).png().toBuffer();
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: BRAND_ICON_BACKGROUND,
    },
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png({ compressionLevel: 9, effort: 10 })
    .toBuffer();
}

/** An .ico holding PNG images, which every current browser reads. */
function ico(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

async function writeIcons(dark: Cutout, markBox: Box): Promise<void> {
  // Small sizes give the mark more of the square: at 16 px every pixel of it counts.
  const small = await Promise.all(
    [16, 32, 48].map(async (size) => ({
      size,
      png: await icon(dark, markBox, size, 0.92),
    })),
  );
  await writeFile(out(BRAND_ICONS.favicon), ico(small));
  await writeFile(
    out(BRAND_ICONS.favicon32),
    await icon(dark, markBox, 32, 0.92),
  );
  // iOS rounds the corners itself and adds nothing: keep a margin like other home screen icons.
  await writeFile(out(BRAND_ICONS.apple), await icon(dark, markBox, 180, 0.72));
  await writeFile(
    out(BRAND_ICONS.icon192),
    await icon(dark, markBox, 192, 0.76),
  );
  await writeFile(
    out(BRAND_ICONS.icon512),
    await icon(dark, markBox, 512, 0.76),
  );
  // Android may cut a maskable icon to a circle of 80 % of the side: the mark's box must fit in it.
  await writeFile(
    out(BRAND_ICONS.maskable512),
    await icon(dark, markBox, 512, 0.56),
  );
}

await mkdir(OUT_DIR, { recursive: true });
const report: string[] = [];
for (const theme of BRAND_THEMES) {
  const image = await cutOut(theme);
  const found = boxes(image);
  for (const variant of ["full", "mark"] as const) {
    report.push(
      ...(await writePictures(image, theme, variant, found[variant])),
    );
  }
  if (theme === "dark") await writeIcons(image, found.mark);
  report.push(
    `${theme}: full ${JSON.stringify(found.full)} mark ${JSON.stringify(found.mark)}`,
  );
}
process.stdout.write(`brand: written to public/brand/\n${report.join("\n")}\n`);
