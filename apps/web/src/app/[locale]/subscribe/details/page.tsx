import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { DetailsForm } from "@/components/sections/subscribe/details-form"
import { OrderSummary } from "@/components/sections/subscribe/order-summary"
import { SubscribeSteps } from "@/components/sections/subscribe/steps"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Link, redirect } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { firstParam, planSelectionSchema } from "@/lib/checkout/schema"
import { pageMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return {
    ...(await pageMetadata(locale as Locale, "subscribe.details", "/subscribe/details")),
    // a mid-funnel page with state in its URL — nothing a search index needs
    robots: { index: false, follow: false },
  }
}

/**
 * Step two: the office behind the subscription. The plan selection arrives
 * in the URL, is validated server-side here (a broken link restarts the
 * flow calmly), and travels onward through the form's hidden fields.
 */
export default async function SubscribeDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const sp = await searchParams
  const parsed = planSelectionSchema.safeParse({
    plan: firstParam(sp.plan),
    units: firstParam(sp.units),
  })
  if (!parsed.success) {
    redirect({ href: "/subscribe", locale })
  }
  const { plan, units } = parsed.data!

  const t = await getTranslations("subscribe")

  return (
    <main id="main" className="flex-1">
      <Section
        drift={false}
        className="bg-aurora-hero -mt-16 overflow-hidden pt-16"
        innerClassName="pt-14 pb-10 sm:pt-16 sm:pb-12"
      >
        <div className="animate-hero-enter">
          <SubscribeSteps
            current={2}
            labels={[t("steps.plan"), t("steps.details"), t("steps.payment")]}
          />
          <SectionHeading
            as="h1"
            eyebrow={t("details.eyebrow")}
            title={t("details.title")}
            lede={t("details.lede")}
            ledger={false}
            className="mt-10"
          />
        </div>
      </Section>

      <Section innerClassName="pt-2 pb-24 sm:pt-4 sm:pb-32">
        <div className="mx-auto grid max-w-4xl items-start gap-8 lg:grid-cols-[2fr_3fr] lg:gap-10">
          <div>
            <OrderSummary plan={plan} units={units} />
            <p className="mt-3 text-center text-sm lg:text-start">
              <Link
                href={{ pathname: "/subscribe", query: { plan, units: String(units) } }}
                className="text-lumen hover:text-foreground underline decoration-from-font underline-offset-4 transition-colors"
              >
                {t("details.changePlan")}
              </Link>
            </p>
          </div>
          <div className="glass rounded-2xl p-6 sm:p-8">
            <DetailsForm plan={plan} units={units} />
          </div>
        </div>
      </Section>
    </main>
  )
}
