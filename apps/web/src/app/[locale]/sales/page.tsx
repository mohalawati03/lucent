import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"
import { ArrowRightIcon } from "lucide-react"

import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { CommissionCard, ListingPhone, MatchCard } from "@/components/sections/sales/illustrations"
import { FeatureSection } from "@/components/shared/feature-section"
import { PageClosing } from "@/components/shared/page-closing"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "sales", "/sales")
}

/**
 * /sales (the Oct 2026 spec §5): the property sales module — the public
 * listings website under the office's name (owner details never shown), the
 * property types, agents and responsibility, customers and matching,
 * commissions, and the developer portal — then the one action.
 */
export default async function SalesPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("sales")
  const closing = await getTranslations("common.closing")

  const points = (key: string) => t.raw(`sections.${key}.points`) as string[]

  return (
    <main id="main" className="flex-1">
      <section className="bg-aurora-hero relative -mt-16 overflow-hidden pt-16">
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pt-14 pb-20 sm:px-6 sm:pt-24 sm:pb-28 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
          <div className="animate-hero-enter" style={{ "--hero-delay": "0.2s" } as React.CSSProperties}>
            <p className="text-eyebrow text-lumen">{t("hero.eyebrow")}</p>
            <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
            <h1 className="text-h1 mt-6 text-balance">{t("hero.title")}</h1>
            <p className="text-lede text-muted-foreground mt-6 max-w-xl">{t("hero.lede")}</p>
            <div className="mt-9">
              <Button variant="luminous" size="xl" asChild>
                <Link href="/demo">{closing("cta")}</Link>
              </Button>
            </div>
          </div>
          <figure className="animate-hero-enter" style={{ "--hero-delay": "0.5s" } as React.CSSProperties}>
            <ListingPhone />
            <figcaption className="text-muted-foreground mt-5 text-center text-sm">{t("hero.caption")}</figcaption>
          </figure>
        </div>
      </section>

      <FeatureSection
        id="listings"
        index={1}
        title={t("sections.listings.title")}
        body={t("sections.listings.body")}
        points={points("listings")}
      />
      <FeatureSection
        id="property-types"
        index={2}
        title={t("sections.types.title")}
        body={t("sections.types.body")}
        points={points("types")}
        flip
      />
      <FeatureSection
        id="agents"
        index={3}
        title={t("sections.agents.title")}
        body={t("sections.agents.body")}
        points={points("agents")}
      />
      <FeatureSection
        id="customers"
        index={4}
        title={t("sections.customers.title")}
        body={t("sections.customers.body")}
        quote={t("sections.customers.quote")}
        aside={<MatchCard />}
        flip
      />
      <FeatureSection
        id="commissions"
        index={5}
        title={t("sections.commissions.title")}
        body={t("sections.commissions.body")}
        aside={<CommissionCard />}
      />
      <FeatureSection
        id="developer-portal"
        index={6}
        title={t("sections.developer.title")}
        body={t("sections.developer.body")}
        footer={
          <Link
            href="/developers"
            className="text-lumen inline-flex items-center gap-2 text-base font-medium underline-offset-4 hover:underline"
          >
            {t("sections.developer.link")}
            <ArrowRightIcon aria-hidden="true" className="size-4 rtl:-scale-x-100" />
          </Link>
        }
      />

      <PageClosing />
    </main>
  )
}
