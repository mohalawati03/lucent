import type { MetadataRoute } from "next"

import { getPathname } from "@/i18n/navigation"
import { routing } from "@/i18n/routing"
import { SITE_ROUTES, SITE_URL } from "@/lib/metadata"

export default function sitemap(): MetadataRoute.Sitemap {
  return SITE_ROUTES.flatMap((href) =>
    routing.locales.map((locale) => ({
      url: SITE_URL + getPathname({ locale, href }),
      lastModified: new Date(),
      alternates: {
        languages: Object.fromEntries(
          routing.locales.map((l) => [l, SITE_URL + getPathname({ locale: l, href })])
        ),
      },
    }))
  )
}
