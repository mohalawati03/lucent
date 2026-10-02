import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { ParallaxLayer } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { SilkVeil } from "@/components/motion/silk-veil"
import { PricingCalculator } from "@/components/sections/pricing/calculator"
import { PricingComparison } from "@/components/sections/pricing/comparison"
import { PricingFees, PricingIncluded } from "@/components/sections/pricing/included"
import { PriceBlock } from "@/components/sections/pricing/price-block"
import { PRICING_QUESTIONS, PricingFaq } from "@/components/sections/pricing/pricing-faq"
import { WorkedExamples } from "@/components/sections/pricing/worked-examples"
import { HERO_SHELL } from "@/components/shared/hero-shell"
import { JsonLd } from "@/components/shared/json-ld"
import { PageClosing } from "@/components/shared/page-closing"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import type { Locale } from "@/i18n/routing"
import { pageMetadata, softwareApplicationJsonLd } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "pricing", "/pricing")
}

/**
 * /pricing (the Oct 2026 spec §7, first in its build order). The price, the
 * six worked examples, the calculator, everything included, no fees, the
 * honest comparison and the seven questions — then the one action.
 */
export default async function PricingPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const t = await getTranslations("pricing")

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: PRICING_QUESTIONS.map((key) => ({
      "@type": "Question",
      name: t(`faq.${key}.q`),
      acceptedAnswer: { "@type": "Answer", text: t(`faq.${key}.a`) },
    })),
  }

  return (
    <main id="main" className="flex-1">
      <JsonLd data={faqJsonLd} />
      <JsonLd data={softwareApplicationJsonLd(locale as Locale, t("meta.description"))} />

      <Section
        drift={false}
        className={`bg-aurora-hero overflow-hidden ${HERO_SHELL}`}
        innerClassName="py-20 sm:py-24"
      >
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <div className="animate-hero-enter relative">
          <SectionHeading
            as="h1"
            eyebrow={t("hero.eyebrow")}
            title={t("hero.title")}
            ledger={false}
          />
          <PriceBlock />
        </div>
      </Section>

      <WorkedExamples />

      <Section width="default" innerClassName="pt-12 pb-16 sm:pt-16 sm:pb-24">
        <Reveal>
          <SectionHeading
            eyebrow={t("calculator.eyebrow")}
            title={t("calculator.title")}
            ledger={false}
          />
        </Reveal>
        <PricingCalculator />
      </Section>

      <PricingIncluded />
      <PricingFees />
      <PricingComparison />
      <PricingFaq />
      <PageClosing />
    </main>
  )
}
