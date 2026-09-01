import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { PlanChooser } from "@/components/sections/subscribe/plan-chooser"
import { SubscribeSteps } from "@/components/sections/subscribe/steps"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import type { Locale } from "@/i18n/routing"
import { clampUnits, isPlanCycle } from "@/lib/checkout/plan"
import { firstParam } from "@/lib/checkout/schema"
import { pageMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "subscribe", "/subscribe")
}

/**
 * Step one of the public checkout: choose the cycle, set the unit count,
 * watch the figure. The chooser's state rides the URL (?plan=&units=), so
 * "Change plan" from later steps returns here with nothing forgotten.
 */
export default async function SubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const t = await getTranslations("subscribe")

  // Lenient re-entry: a malformed param falls back to the defaults rather
  // than bouncing a visitor who merely edited the address bar.
  const sp = await searchParams
  const rawPlan = firstParam(sp.plan)
  const rawUnits = Number.parseInt(firstParam(sp.units) ?? "", 10)

  return (
    <main id="main" className="flex-1">
      {/* a compact aurora band, not a full hero — this page is a doorway,
          and the chooser below it is the room */}
      <Section
        drift={false}
        className="bg-aurora-hero -mt-16 overflow-hidden pt-16"
        innerClassName="pt-14 pb-10 sm:pt-16 sm:pb-12"
      >
        <div className="animate-hero-enter">
          <SubscribeSteps
            current={1}
            labels={[t("steps.plan"), t("steps.details"), t("steps.payment")]}
          />
          <SectionHeading
            as="h1"
            eyebrow={t("plan.eyebrow")}
            title={t("plan.title")}
            lede={t("plan.lede")}
            ledger={false}
            className="mt-10"
          />
        </div>
      </Section>

      <Section width="narrow" innerClassName="pt-2 pb-24 sm:pt-4 sm:pb-32">
        <PlanChooser
          initialPlan={isPlanCycle(rawPlan) ? rawPlan : undefined}
          initialUnits={Number.isFinite(rawUnits) ? clampUnits(rawUnits) : undefined}
        />
      </Section>
    </main>
  )
}
