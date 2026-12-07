import { readFile, stat } from "node:fs/promises";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  BRAND_DENSITIES,
  BRAND_FORMATS,
  BRAND_ICONS,
  BRAND_MAX_BYTES,
  BRAND_SIZE,
  BRAND_THEMES,
  BRAND_VARIANTS,
  brandSrc,
  brandSrcSet,
} from "./brand";

// The files are written by scripts/brand/build.mts; these tests keep them the size the page says
// (no stretching, sharp on 2x and 3x screens), light enough for a phone on 4G, and cut out.
function served(path: string): string {
  return new URL(`../../public${path}`, import.meta.url).pathname;
}

const PICTURES = BRAND_VARIANTS.flatMap((variant) =>
  BRAND_THEMES.flatMap((theme) =>
    BRAND_DENSITIES.flatMap((density) =>
      BRAND_FORMATS.map((format) => ({ variant, theme, density, format })),
    ),
  ),
);

describe("logo pictures", () => {
  it.each(PICTURES)(
    "$variant-$theme@$density x.$format is the page size times the density, with transparency",
    async ({ variant, theme, density, format }) => {
      const meta = await sharp(
        served(brandSrc(variant, theme, density, format)),
      ).metadata();
      expect(meta.width).toBe(BRAND_SIZE[variant].width * density);
      expect(meta.height).toBe(BRAND_SIZE[variant].height * density);
      expect(meta.hasAlpha).toBe(true);
    },
  );

  it.each(
    BRAND_VARIANTS.flatMap((variant) =>
      BRAND_THEMES.flatMap((theme) =>
        BRAND_DENSITIES.map((density) => ({ variant, theme, density })),
      ),
    ),
  )(
    "$variant-$theme@$density x.avif stays within its budget",
    async ({ variant, theme, density }) => {
      const { size } = await stat(
        served(brandSrc(variant, theme, density, "avif")),
      );
      expect(size).toBeLessThanOrEqual(BRAND_MAX_BYTES[variant]);
    },
  );

  it.each(
    BRAND_VARIANTS.flatMap((variant) =>
      BRAND_THEMES.map((theme) => ({ variant, theme })),
    ),
  )(
    "$variant-$theme has no background square: the corners are see-through",
    async ({ variant, theme }) => {
      const { data, info } = await sharp(
        served(brandSrc(variant, theme, 2, "png")),
      )
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const alphaAt = (x: number, y: number) =>
        data.readUInt8((y * info.width + x) * 4 + 3);
      const last = { x: info.width - 1, y: info.height - 1 };
      expect([
        alphaAt(0, 0),
        alphaAt(last.x, 0),
        alphaAt(0, last.y),
        alphaAt(last.x, last.y),
      ]).toEqual([0, 0, 0, 0]);
    },
  );

  it("the logo touches the edges of its box: trimmed, centred, not floating in empty space", async () => {
    for (const variant of BRAND_VARIANTS) {
      const { info } = await sharp(served(brandSrc(variant, "dark", 3, "png")))
        .trim({ threshold: 0 })
        .toBuffer({ resolveWithObject: true });
      const full = BRAND_SIZE[variant];
      // contain-fit: one side is filled, the other is within a few percent.
      const filled = Math.max(
        info.width / (full.width * 3),
        info.height / (full.height * 3),
      );
      expect(filled).toBeGreaterThan(0.97);
    }
  });

  it("srcset lists every density of one format", () => {
    expect(brandSrcSet("mark", "dark", "avif")).toBe(
      "/brand/mark-dark@1x.avif 1x, /brand/mark-dark@2x.avif 2x, /brand/mark-dark@3x.avif 3x",
    );
  });
});

describe("icons", () => {
  const SQUARE = [
    { path: BRAND_ICONS.favicon32, size: 32 },
    { path: BRAND_ICONS.apple, size: 180 },
    { path: BRAND_ICONS.icon192, size: 192 },
    { path: BRAND_ICONS.icon512, size: 512 },
    { path: BRAND_ICONS.maskable512, size: 512 },
  ];

  it.each(SQUARE)(
    "$path is a $size px opaque square",
    async ({ path, size }) => {
      const meta = await sharp(served(path)).metadata();
      expect(meta.format).toBe("png");
      expect([meta.width, meta.height]).toEqual([size, size]);
      // iOS paints a transparent home screen icon black; the graphite square is drawn in.
      expect(meta.hasAlpha).toBe(false);
    },
  );

  it("favicon.ico holds 16, 32 and 48 px images", async () => {
    const ico = await readFile(served(BRAND_ICONS.favicon));
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) =>
      ico.readUInt8(6 + i * 16),
    );
    expect(sizes).toEqual([16, 32, 48]);
  });

  it("the maskable icon keeps the mark inside the 80 % safe circle", async () => {
    const { info } = await sharp(served(BRAND_ICONS.maskable512))
      .trim({ threshold: 8 })
      .toBuffer({ resolveWithObject: true });
    const halfDiagonal = Math.hypot(info.width, info.height) / 2;
    expect(halfDiagonal).toBeLessThanOrEqual(512 * 0.4);
  });
});
