import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { PropertyFaq } from "@/components/sections/property/faq"
import { PropertyCapabilityStack } from "@/components/sections/property/capability-stack"
import { PropertyFounding } from "@/components/sections/property/founding"
import { PropertyPreview } from "@/components/sections/property/preview"
import { PropertyPricing } from "@/components/sections/property/pricing"
import { PropertyHero } from "@/components/sections/property/property-hero"
import { JsonLd } from "@/components/shared/json-ld"
import type { Locale } from "@/i18n/routing"
import { pageMetadata, SITE_URL } from "@/lib/metadata"
import { PLAN_PRICES_OMR } from "@/lib/pricing"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "property", "/product")
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const faq = await getTranslations("property.faq")
  const products = await getTranslations("products")
  const pricing = await getTranslations("property.pricing")

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: (["q1", "q2", "q3", "q4", "q5", "q6"] as const).map((key) => ({
      "@type": "Question",
      name: faq(`${key}.q`),
      acceptedAnswer: { "@type": "Answer", text: faq(`${key}.a`) },
    })),
  }

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: `Lucent ${products("property.name")}`,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${SITE_URL}/${locale}/product`,
    // 0071: two flat plans, each its own offer at its monthly price
    offers: (["sales", "rental"] as const).map((plan) => ({
      "@type": "Offer",
      name: pricing(`plans.${plan}.name`),
      price: PLAN_PRICES_OMR[plan].monthly.toFixed(3),
      priceCurrency: "OMR",
      description: pricing(`plans.${plan}.for`),
    })),
  }

  return (
    <main id="main" className="flex-1">
      <JsonLd data={faqJsonLd} />
      <JsonLd data={productJsonLd} />
      <PropertyHero />
      <PropertyPreview />
      <PropertyPricing />
      <PropertyCapabilityStack />
      <PropertyFounding />
      <PropertyFaq />
    </main>
  )
}
