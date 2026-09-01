import { Suspense } from "react"
import type { Metadata } from "next"
import { IBM_Plex_Sans_Arabic, Inter } from "next/font/google"
import localFont from "next/font/local"
import { NextIntlClientProvider } from "next-intl"
import { getMessages } from "next-intl/server"

import { orgThemeVars } from "@/components/theme/org-theme"
import { DirectionProvider } from "@/components/ui/direction"
import { Toaster } from "@/components/ui/sonner"
import { RouteProgress } from "@/components/workspace/route-progress"
import { dirFor } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { getOrgContext, orgDisplayName } from "@/lib/org"
import { readTableStripes } from "@/lib/stripes-preference"
import { resolveThemeChoice } from "@/lib/theme-preference"

import "./globals.css"

/*
 * General Sans is the founder's Figma face: free from Fontshare under the ITF
 * Free Font License, absent from Google Fonts, and self-hosted here so it is
 * not a third-party request on every page of a workspace. Three weights,
 * because the design uses three (400 / 500 / 600) and a fourth would be
 * download weight nobody reads.
 *
 * `adjustFontFallback: "Arial"` keeps the behaviour globals.css relies on: the
 * metric-matched fallback next/font appends carries Arabic glyphs, so a Latin
 * page never falls through to Plex Arabic mid-sentence.
 *
 * It has NO ARABIC of its own. Arabic is Plex Arabic's job, and the rtl branch
 * in globals.css puts Plex first there.
 */
const generalSans = localFont({
  src: [
    { path: "./fonts/GeneralSans-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/GeneralSans-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/GeneralSans-Semibold.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-latin",
  display: "swap",
  adjustFontFallback: "Arial",
})

/* The design's second Latin face, and the one that renders if General Sans
   ever fails: it sits between General Sans and Plex Arabic in the stack. */
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" })

/* Plex Arabic carries Latin glyphs drawn to pair with it, so it also serves
   the Latin runs inside Arabic pages (names, unit numbers, OMR). */
const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600"],
  variable: "--font-arabic",
})

export async function generateMetadata(): Promise<Metadata> {
  const [locale, org] = await Promise.all([resolveLocale(), getOrgContext()])
  const name = org ? orgDisplayName(org, locale) : "Lucent"

  return {
    title: { default: name, template: `%s · ${name}` },
    /* A workspace holds one client's tenants, contracts and money. It has no
       business in a search index. */
    robots: { index: false, follow: false },
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [locale, org, theme, striped] = await Promise.all([
    resolveLocale(),
    getOrgContext(),
    /* users.theme first (0030), cookie as the no-FOUC mirror: the server
       stamps the right palette in the first byte on a brand-new device too. */
    resolveThemeChoice(),
    /* Zebra stripes (note 16): cookie only, default on. Stamped here for the
       same no-flash reason as the theme — the stripe rule in globals.css keys
       off this attribute's absence. */
    readTableStripes(),
  ])
  const dir = dirFor(locale)
  const messages = await getMessages()

  return (
    <html
      lang={locale}
      dir={dir}
      /* Stamped only for an explicit choice. "system" is the absence of the
         attribute, which is what hands the decision to the media query in
         globals.css, so the first paint is already right and nothing has to
         correct it afterwards. */
      data-theme={theme === "system" ? undefined : theme}
      /* Same absence-is-default grammar as the theme: striped tables are the
         product's resting state, so only the opt-OUT is ever written. */
      data-stripes={striped ? undefined : "off"}
      style={orgThemeVars(
        org?.primaryColor ?? null,
        org?.accentColor ?? null,
        org?.backgroundColor ?? null
      )}
      className={`${generalSans.variable} ${inter.variable} ${plexArabic.variable} h-full antialiased`}
    >
      <body className="min-h-svh">
        <NextIntlClientProvider messages={messages}>
          <DirectionProvider dir={dir}>
            {/* Suspense because RouteProgress reads useSearchParams; fallback
                null — a progress bar has no loading state of its own. */}
            <Suspense fallback={null}>
              <RouteProgress />
            </Suspense>
            {children}
            {/* Sonner keeps its own palette rather than reading ours, and its
                three states are ours exactly, so the choice is handed straight
                over: a toast on a dark page is a dark toast. */}
            <Toaster theme={theme} />
          </DirectionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}

