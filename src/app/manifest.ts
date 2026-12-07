import type { MetadataRoute } from "next";

import { ru } from "@/i18n/ru";
import { BRAND_ICON_BACKGROUND, BRAND_ICONS } from "@/lib/brand";
import { HOME_PATH } from "@/features/auth/routes";

/**
 * "Add to home screen" on a phone. Served without the proxy, so it has no request language: the
 * name is the Russian one, the default of the interface.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: ru.app.name,
    short_name: ru.app.name,
    description: ru.app.description,
    start_url: HOME_PATH,
    display: "standalone",
    background_color: BRAND_ICON_BACKGROUND,
    theme_color: BRAND_ICON_BACKGROUND,
    icons: [
      { src: BRAND_ICONS.icon192, sizes: "192x192", type: "image/png" },
      { src: BRAND_ICONS.icon512, sizes: "512x512", type: "image/png" },
      {
        src: BRAND_ICONS.maskable512,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
