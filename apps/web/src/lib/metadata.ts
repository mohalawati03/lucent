import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { getPathname } from "@/i18n/navigation"
import { routing, type Locale } from "@/i18n/routing"

/* The one URL that feeds metadataBase, every canonical and hreflang, the
   sitemap, robots' sitemap pointer, JSON-LD, and the Tap charge redirect. A
   missing env var on a production deploy must NOT quietly ship localhost
   into all of those - fall back to the real domain when Vercel says this is
   production, and to localhost only in dev. */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_ENV === "production"
    ? "https://lucentsuite.com"
    : "http://localhost:3000")

/**
 * Canonical + hreflang alternates for a locale-prefixed route. Spread into
 * a page's generateMetadata result as `alternates`.
 */
export function localeAlternates(locale: Locale, href: string) {
  const url = (l: Locale) => SITE_URL + getPathname({ locale: l, href })
  const languages = Object.fromEntries(routing.locales.map((l) => [l, url(l)]))

  return {
    canonical: url(locale),
    languages: {
      ...languages,
      "x-default": url(routing.defaultLocale),
    },
  }
}

/**
 * Standard page metadata: title/description from `<namespace>.meta` plus
 * canonical + hreflang alternates.
 */
export async function pageMetadata(
  locale: Locale,
  namespace: string,
  href: string
): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: `${namespace}.meta` })

  return {
    title: t("title"),
    description: t("description"),
    alternates: localeAlternates(locale, href),
  }
}

/** Legal pages keep title/description directly under legal.<slug>. */
export async function legalMetadata(
  locale: Locale,
  slug: "privacy" | "terms" | "refunds",
  href: string
): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: `legal.${slug}` })

  return {
    title: t("title"),
    description: t("description"),
    alternates: localeAlternates(locale, href),
  }
}

/** Every indexable route, single source for the sitemap and OG coverage.
 *  /subscribe is the funnel's one PUBLIC door (its meta description is
 *  written for search); its children stay out - they are noindexed. */
export const SITE_ROUTES = [
  "/",
  "/product",
  "/pricing",
  "/about",
  "/faq",
  "/contact",
  "/referral",
  "/demo",
  "/live-demo",
  "/subscribe",
  "/privacy",
  "/terms",
  "/refund-policy",
] as const
