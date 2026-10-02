import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { getLegalDoc, type LegalSlug } from "@/content/legal"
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

/* The pages with their own Open Graph image (public/og/<key>-<locale>.png,
   rendered in a real browser so Arabic is shaped — next/og cannot shape it).
   A WhatsApp paste is how links travel in this market (the Oct 2026 spec),
   so each of these shows its own headline in the reader's language. Any
   other page (the policies) shows the home page's. */
const OG_KEYS: Record<string, string> = {
  "/": "home",
  "/pricing": "pricing",
  "/rental": "rental",
  "/sales": "sales",
  "/developers": "developers",
  "/demo": "demo",
  "/live-demo": "live-demo",
  "/affiliate": "affiliate",
  "/about": "about",
  "/contact": "contact",
  "/features": "features",
  "/faq": "faq",
}

/**
 * openGraph + twitter for one page. Next replaces a parent's `openGraph`
 * object rather than merging it, so the site-wide fields are restated here.
 */
export function socialMetadata(
  locale: Locale,
  href: string,
  title: string,
  description: string
): Pick<Metadata, "openGraph" | "twitter"> {
  const key = OG_KEYS[href] ?? OG_KEYS["/"]
  const images = [{ url: `/og/${key}-${locale}.png`, width: 1200, height: 630, alt: title }]
  return {
    openGraph: {
      title,
      description,
      url: SITE_URL + getPathname({ locale, href }),
      siteName: "Lucent",
      type: "website",
      locale: locale === "ar" ? "ar_OM" : "en_US",
      alternateLocale: locale === "ar" ? "en_US" : "ar_OM",
      images,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: images.map((image) => image.url),
    },
  }
}

/**
 * Standard page metadata: title/description from `<namespace>.meta`,
 * canonical + hreflang alternates, and the page's own social image.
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
    ...socialMetadata(locale, href, t("title"), t("description")),
  }
}

/** A policy page: its title is the document's own, its description is
 *  written under legal.descriptions.<slug>. */
export async function legalMetadata(
  locale: Locale,
  slug: LegalSlug,
  href: string
): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "legal.descriptions" })

  const title = getLegalDoc(slug, locale).title
  return {
    title,
    description: t(slug),
    alternates: localeAlternates(locale, href),
    ...socialMetadata(locale, href, title, t(slug)),
  }
}

/** Every indexable route, single source for the sitemap and OG coverage.
 *  /subscribe is the funnel's one PUBLIC door (its meta description is
 *  written for search); its children stay out - they are noindexed. */
export const SITE_ROUTES = [
  "/",
  "/rental",
  "/sales",
  "/developers",
  "/features",
  "/pricing",
  "/about",
  "/faq",
  "/contact",
  "/affiliate",
  "/demo",
  "/live-demo",
  "/subscribe",
  "/legal/terms",
  "/legal/privacy",
  "/legal/refunds",
  "/legal/sla",
  "/legal/acceptable-use",
  "/legal/dpa",
] as const

/**
 * The product as structured data (the Oct 2026 spec §11): SoftwareApplication
 * with offers that state the real price — 0.650 OMR per active unit a month,
 * 0.100 per archived unit, 25 OMR minimum — and never a reduced yearly rate.
 */
export function softwareApplicationJsonLd(locale: Locale, description: string) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Lucent",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: ["ar", "en"],
    url: SITE_URL + getPathname({ locale, href: "/" }),
    description,
    offers: {
      "@type": "Offer",
      url: SITE_URL + getPathname({ locale, href: "/pricing" }),
      priceCurrency: "OMR",
      price: "0.650",
      priceSpecification: [
        {
          "@type": "UnitPriceSpecification",
          price: "0.650",
          priceCurrency: "OMR",
          unitText: "active unit per month",
        },
        {
          "@type": "UnitPriceSpecification",
          price: "0.100",
          priceCurrency: "OMR",
          unitText: "archived unit per month",
        },
        {
          "@type": "PriceSpecification",
          minPrice: "25.000",
          priceCurrency: "OMR",
          description: "Minimum bill per month",
        },
      ],
    },
  }
}
