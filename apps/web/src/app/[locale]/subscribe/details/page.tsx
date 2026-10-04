import type { Metadata } from "next"
import { cookies } from "next/headers"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { DetailsForm } from "@/components/sections/subscribe/details-form"
import { OrderSummary } from "@/components/sections/subscribe/order-summary"
import { SubscribeSteps } from "@/components/sections/subscribe/steps"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Link, redirect } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { firstParam, planSelectionSchema, selectionQuery } from "@/lib/checkout/schema"
import { pageMetadata } from "@/lib/metadata"
import { REF_CODE, REF_COOKIE, parseRefCookie } from "@/lib/referral"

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
 * flow calmly), and travels onward through the form's hidden fields. For
 * the free week (0071) this is the last step: its submit starts the week.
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
    cycle: firstParam(sp.cycle),
    trial: firstParam(sp.trial),
  })
  if (!parsed.success) {
    redirect({ href: "/subscribe", locale })
  }
  const selection = parsed.data!
  const { plan, cycle, trial } = selection

  // A partner's link remembered for this browser (0047), and any code typed
  // here before (a visitor who stepped back from checkout).
  const linked = parseRefCookie((await cookies()).get(REF_COOKIE)?.value)
  const typed = firstParam(sp.ref)

  const t = await getTranslations("subscribe")

  return (
    <main id="main" className="flex-1">
      <Section
        drift={false}
        className="-mt-16 overflow-hidden pt-16"
        innerClassName="pt-14 pb-10 sm:pt-16 sm:pb-12"
      >
        <div className="animate-hero-enter">
          <SubscribeSteps
            current={2}
            labels={[t("steps.plan"), t("steps.details"), trial ? t("steps.start") : t("steps.payment")]}
          />
          <SectionHeading
            as="h1"
            eyebrow={t("details.eyebrow")}
            title={t("details.title")}
            lede={trial ? t("details.ledeTrial") : t("details.lede")}
            ledger={false}
            className="mt-10"
          />
        </div>
      </Section>

      <Section innerClassName="pt-2 pb-24 sm:pt-4 sm:pb-32">
        <div className="mx-auto grid max-w-4xl items-start gap-8 lg:grid-cols-[2fr_3fr] lg:gap-10">
          <div>
            <OrderSummary plan={plan} cycle={cycle} trial={trial} />
            <p className="mt-3 text-center text-sm lg:text-start">
              <Link
                href={{ pathname: "/subscribe", query: selectionQuery(selection) }}
                className="text-lumen hover:text-foreground underline decoration-from-font underline-offset-4 transition-colors"
              >
                {t("details.changePlan")}
              </Link>
            </p>
          </div>
          <div className="glass rounded-2xl p-6 sm:p-8">
            <DetailsForm
              plan={plan}
              cycle={cycle}
              trial={trial}
              linkedCode={linked?.code ?? null}
              typedCode={typed && REF_CODE.test(typed) ? typed.toUpperCase() : null}
            />
          </div>
        </div>
      </Section>
    </main>
  )
}
