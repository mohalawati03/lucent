import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { HomeDifferentiators } from "@/components/sections/home/differentiators"
import { HomeFeatureStrip } from "@/components/sections/home/feature-strip"
import { HomeHero } from "@/components/sections/home/hero"
import { HomeModules } from "@/components/sections/home/modules"
import { HomeProblem } from "@/components/sections/home/problem"
import { JsonLd } from "@/components/shared/json-ld"
import { PageClosing } from "@/components/shared/page-closing"
import type { Locale } from "@/i18n/routing"
import { localeAlternates, socialMetadata, softwareApplicationJsonLd } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "home.meta" })

  return {
    title: { absolute: t("title") },
    description: t("description"),
    alternates: localeAlternates(locale as Locale, "/"),
    ...socialMetadata(locale as Locale, "/", t("title"), t("description")),
  }
}

/**
 * Home (the Oct 2026 spec §3): one platform, two modules — the hero with the
 * product in Arabic, the problem, the two modules, the six features, the four
 * differentiators, and the one action. No testimonials, logos or counts until
 * there are real ones to show (§3.6).
 */
export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const site = await getTranslations("site")

  return (
    <main id="main" className="flex-1">
      <JsonLd data={softwareApplicationJsonLd(locale as Locale, site("description"))} />
      <HomeHero />
      <HomeProblem />
      <HomeModules />
      <HomeFeatureStrip />
      <HomeDifferentiators />
      <PageClosing />
    </main>
  )
}
