import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { TrustedBy } from "@/components/sections/home/trusted-by"
import { PropertyCreed } from "@/components/sections/property/creed"
import { HomeProblem } from "@/components/sections/home/problem"
import { HomeCredo } from "@/components/sections/home/credo"
import { HomeFlagship } from "@/components/sections/home/flagship"
import { HomeHero } from "@/components/sections/home/hero"
import { HomeWhiteLabel } from "@/components/sections/home/white-label"
import type { Locale } from "@/i18n/routing"
import { localeAlternates } from "@/lib/metadata"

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
  }
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <main id="main" className="flex-1">
      <HomeHero />
      <TrustedBy />
      <HomeProblem />
      <HomeFlagship />
      <HomeCredo />
      <PropertyCreed />
      <HomeWhiteLabel />
    </main>
  )
}
