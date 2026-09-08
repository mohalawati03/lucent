import type { MetadataRoute } from "next"

import { getPathname } from "@/i18n/navigation"
import { routing } from "@/i18n/routing"
import { SITE_ROUTES, SITE_URL } from "@/lib/metadata"

export default function sitemap(): MetadataRoute.Sitemap {
  /* No lastModified: stamping every URL with the build date teaches crawlers
     the field is meaningless. The alternates carry x-default (pointing at the
     default locale) so the sitemap's hreflang agrees with the on-page
     localeAlternates - two sources that disagree read as a mistake. */
  return SITE_ROUTES.flatMap((href) =>
    routing.locales.map((locale) => ({
      url: SITE_URL + getPathname({ locale, href }),
      alternates: {
        languages: {
          ...Object.fromEntries(
            routing.locales.map((l) => [l, SITE_URL + getPathname({ locale: l, href })])
          ),
          "x-default": SITE_URL + getPathname({ locale: routing.defaultLocale, href }),
        },
      },
    }))
  )
}
