import "server-only";

import { cookies } from "next/headers";

import {
  BRAND_SIZE,
  BRAND_THEMES,
  type BrandTheme,
  type BrandVariant,
  brandSrc,
  brandSrcSet,
} from "@/lib/brand";
import { THEME_COOKIE } from "@/lib/theme";

// Only one copy is displayed: the class "dark" on <html> (set before the first paint by the theme
// script, for the system theme and the manual switch alike) hides the other. No JavaScript.
const VISIBLE: Record<BrandTheme, string> = {
  light: "block dark:hidden",
  dark: "hidden dark:block",
};

/**
 * The club's logo in the light and the dark copy (D-01). An eager image downloads even while
 * hidden, so only the copy of the theme in the cookie is eager; the other is lazy, and a lazy
 * image that is not displayed is not downloaded until a theme switch shows it. With the system
 * theme the server cannot know which one shows: both are eager.
 */
export async function BrandLogo({
  variant,
  alt,
  priority = false,
  className,
}: {
  variant: BrandVariant;
  alt: string;
  /** The largest element of the screen (sign-in): asked for before other images. */
  priority?: boolean;
  className?: string;
}) {
  const preference = (await cookies()).get(THEME_COOKIE)?.value;
  const { width, height } = BRAND_SIZE[variant];
  return (
    <span className={`inline-flex shrink-0 ${className ?? ""}`}>
      {BRAND_THEMES.map((theme) => {
        const eager =
          preference !== "light" && preference !== "dark"
            ? true
            : preference === theme;
        return (
          <picture key={theme}>
            <source
              type="image/avif"
              srcSet={brandSrcSet(variant, theme, "avif")}
            />
            <source
              type="image/webp"
              srcSet={brandSrcSet(variant, theme, "webp")}
            />
            <img
              src={brandSrc(variant, theme, 1, "png")}
              srcSet={brandSrcSet(variant, theme, "png")}
              alt={alt}
              width={width}
              height={height}
              decoding="async"
              loading={eager ? "eager" : "lazy"}
              fetchPriority={priority && eager ? "high" : "auto"}
              data-brand={variant}
              data-brand-theme={theme}
              className={`select-none ${VISIBLE[theme]}`}
              draggable={false}
            />
          </picture>
        );
      })}
    </span>
  );
}
