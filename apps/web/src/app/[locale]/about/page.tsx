import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"

import { AboutGallery } from "@/components/sections/about/about-gallery"
import { AboutGulf } from "@/components/sections/about/gulf"
import { AboutHero } from "@/components/sections/about/about-hero"
import { FounderLetter } from "@/components/sections/about/founder-letter"
import { AboutPrinciples } from "@/components/sections/about/principles"
import { AboutTimeline } from "@/components/sections/about/timeline"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "about", "/about")
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <main id="main" className="flex-1">
      <AboutHero />
      <FounderLetter />
      <AboutPrinciples />
      <AboutTimeline />
      <AboutGallery />
      <AboutGulf />
    </main>
  )
}
