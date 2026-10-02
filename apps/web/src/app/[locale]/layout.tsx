import type { Metadata } from "next"
import { Instrument_Serif, Inter, Jost } from "next/font/google"
import { notFound } from "next/navigation"
import { preload } from "react-dom"
import { hasLocale, NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server"

import { LazyChatWidget } from "@/components/chat/lazy-widget"
import { MotionProvider } from "@/components/motion/motion-provider"
import { IdleOffscreen } from "@/components/motion/idle-offscreen"
import { ConsentedAnalytics, CookieBanner } from "@/components/shared/analytics-consent"
import { IntroBloom } from "@/components/shared/intro-bloom"
import { JsonLd } from "@/components/shared/json-ld"
import { SiteFooter } from "@/components/shared/site-footer"
import { SiteHeader } from "@/components/shared/site-header"
import { ThemeProvider } from "@/components/theme-provider"
import { DirectionProvider } from "@/components/ui/direction"

import { routing } from "@/i18n/routing"
import { company } from "@/content/company"
import { pickClientMessages } from "@/lib/client-messages"
import { SITE_URL } from "@/lib/metadata"

import "../globals.css"

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  /* not preloaded: body text paints in its size-matched fallback and swaps
     when Inter arrives. Every preloaded file was weighed against the first
     paint on a slow phone (the Oct 2026 Lighthouse target), and the body
     face is the one whose swap nobody notices. */
  preload: false,
})

const jost = Jost({
  subsets: ["latin"],
  variable: "--font-jost",
})

/* Instrument Serif: the headline accent only — two or three words per
   headline, on a handful of headlines. A high-contrast display serif with a
   drawn italic, so it differs from Jost in stroke modulation and axis at
   once; one weight, loaded latin-only, and never used for Arabic (see
   components/shared/accent.tsx). */
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  /* italic only: the accent is never set upright, so the roman file would be
     dead weight on every page */
  style: "italic",
  variable: "--font-serif-accent",
})

/* Tajawal: a geometric-humanist Arabic that carries the same calm, airy
   character as Jost, with light weights for the display type. latin too:
   on rtl pages the Arabic-first stack also serves latin runs ("LUCENT",
   "Tap Payments", prices).

   Self-hosted (public/fonts/tajawal, declared in globals.css), not through
   next/font: a next/font preload is per layout, and this layout serves both
   languages, so its five Arabic files were preloaded on every English page
   too. Here only an Arabic page asks for them — before its first paint, as
   it must (measured: unpreloaded, the stylesheet discovers them late and the
   first paint waits). */
const TAJAWAL_ARABIC = ["200", "300", "400", "500", "700"].map(
  (weight) => `/fonts/tajawal/tajawal-${weight}-arabic.woff2`
)

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "site" })

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: `${t("name")} · ${t("tagline")}`,
      template: `%s · ${t("name")}`,
    },
    description: t("description"),
    openGraph: {
      siteName: t("name"),
      type: "website",
      /* og:locale wants language_TERRITORY, not a bare tag */
      locale: locale === "ar" ? "ar_OM" : "en_US",
      alternateLocale: locale === "ar" ? "en_US" : "ar_OM",
    },
    /* without an explicit card type, X and several chat clients ignore the
       OG image and fall back to a bare-text summary */
    twitter: { card: "summary_large_image" },
  }
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }
  setRequestLocale(locale)

  const dir = locale === "ar" ? "rtl" : "ltr"
  /* Arabic never renders the serif accent (it takes Lumen at a lighter
     weight instead), so the Arabic pages do not carry its variable. */
  const fonts = [inter.variable, jost.variable]
  if (locale === "ar") {
    for (const href of TAJAWAL_ARABIC) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" })
  }
  if (locale !== "ar") fonts.push(instrumentSerif.variable)
  const messages = await getMessages()
  const t = await getTranslations({ locale, namespace: "common" })

  return (
    <html
      lang={locale}
      dir={dir}
      suppressHydrationWarning
      className={`${fonts.join(" ")} h-full antialiased`}
    >
      <body className="flex min-h-svh flex-col">
        {/* The no-flash theme init. A locale switch re-renders this whole
            subtree, and React 19 logs a console error for every <script>
            element it re-creates on the client — so the tag rides inside a
            wrapper's innerHTML, which React inserts inert. The browser still
            parses and RUNS it from the initial server HTML, before first
            paint, which is the only time it matters; from hydration on, the
            ThemeProvider owns the class. */}
        <div
          hidden
          dangerouslySetInnerHTML={{
            __html:
              '<script>try{var t=localStorage.theme;if(t!=="dark"&&t!=="light"){var m=document.cookie.match(/(?:^|; )lucent_theme_shared=(light|dark)/);t=m?m[1]:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}if(t==="dark"){var r=document.documentElement;r.classList.add("dark");r.style.colorScheme="dark"}}catch(e){}try{var a=localStorage.getItem("lucent-analytics");if(a==="granted"||a==="denied")document.documentElement.setAttribute("data-analytics",a)}catch(e){}</script>',
          }}
        />
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Lucent",
            legalName: company.legalName,
            url: SITE_URL,
            logo: `${SITE_URL}/icon.svg`,
            email: company.email,
            telephone: "+968 9232 9300",
            address: {
              "@type": "PostalAddress",
              addressLocality: "Muscat",
              addressCountry: "OM",
            },
            areaServed: "OM",
            contactPoint: {
              "@type": "ContactPoint",
              telephone: "+968 9232 9300",
              contactType: "sales",
              availableLanguage: ["ar", "en"],
            },
          }}
        />
        <a
          href="#main"
          className="focus:bg-background focus:text-foreground sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:px-4 focus:py-2 focus:shadow-md"
        >
          {t("skipToContent")}
        </a>
        <NextIntlClientProvider messages={pickClientMessages(messages)}>
          <DirectionProvider dir={dir}>
            <ThemeProvider>
              <MotionProvider>
                <IntroBloom />
                <IdleOffscreen />
                <SiteHeader />
                {children}
                <SiteFooter />
                {/* the guided chat: fixed bottom-end launcher on every page,
                    z-60 — over the sticky header (z-50), under the skip link
                    and intro bloom (z-100). Fixed-position, so it neither
                    joins the page flow nor interferes with scrolling. */}
                <LazyChatWidget />
                <CookieBanner />
                <ConsentedAnalytics />
              </MotionProvider>
            </ThemeProvider>
          </DirectionProvider>
        </NextIntlClientProvider>
        {/* Cookieless page-view counting (Vercel Web Analytics) now renders
            inside the providers as <ConsentedAnalytics />: on unless the
            visitor declines it in the cookie banner (the Oct 2026 spec).
            Needs Web Analytics switched ON for the lucent-web project in the
            Vercel dashboard. */}
      </body>
    </html>
  )
}
