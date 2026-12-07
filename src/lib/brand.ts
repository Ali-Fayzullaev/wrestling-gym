/**
 * The club's logo (D-01), drawn by scripts/brand/build.mts into public/brand/ from the owner's
 * files in assets/brand/. Two variants, each in a light and a dark copy:
 * - full: the monogram with the club's name under it, for the sign-in screens;
 * - mark: the monogram alone, trimmed to its edges, for the app header and the icons.
 */
export const BRAND_THEMES = ["light", "dark"] as const;
export type BrandTheme = (typeof BRAND_THEMES)[number];

export const BRAND_VARIANTS = ["full", "mark"] as const;
export type BrandVariant = (typeof BRAND_VARIANTS)[number];

/** Size on the page in CSS pixels; the files are this size times each density. */
export const BRAND_SIZE: Record<
  BrandVariant,
  { width: number; height: number }
> = {
  full: { width: 216, height: 160 },
  mark: { width: 48, height: 32 },
};

export const BRAND_DENSITIES = [1, 2, 3] as const;
export const BRAND_FORMATS = ["avif", "webp", "png"] as const;
export type BrandFormat = (typeof BRAND_FORMATS)[number];

/** Byte budget of one file in the format a current browser downloads (AVIF), at any density. */
export const BRAND_MAX_BYTES: Record<BrandVariant, number> = {
  full: 40 * 1024,
  mark: 10 * 1024,
};

export function brandSrc(
  variant: BrandVariant,
  theme: BrandTheme,
  density: (typeof BRAND_DENSITIES)[number],
  format: BrandFormat,
): string {
  return `/brand/${variant}-${theme}@${density}x.${format}`;
}

/** The srcset of one format: the browser picks the density of the screen. */
export function brandSrcSet(
  variant: BrandVariant,
  theme: BrandTheme,
  format: BrandFormat,
): string {
  return BRAND_DENSITIES.map(
    (density) => `${brandSrc(variant, theme, density, format)} ${density}x`,
  ).join(", ");
}

/**
 * The opaque icons: browser tab, home screen, installed app. The mark sits on the graphite of the
 * dark theme (--background), so it looks the same on any wallpaper and in any tab strip.
 */
export const BRAND_ICON_BACKGROUND = "#101214";

export const BRAND_ICONS = {
  favicon: "/brand/favicon.ico",
  favicon32: "/brand/icon-32.png",
  apple: "/brand/apple-touch-icon.png",
  icon192: "/brand/icon-192.png",
  icon512: "/brand/icon-512.png",
  maskable512: "/brand/icon-maskable-512.png",
} as const;
