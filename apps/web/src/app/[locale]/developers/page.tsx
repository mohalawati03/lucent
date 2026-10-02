import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"
import { BuildingIcon, CheckIcon, HistoryIcon, LayoutGridIcon, RefreshCwIcon, SmartphoneIcon, UsersIcon } from "lucide-react"

import { ParallaxLayer } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { SilkVeil } from "@/components/motion/silk-veil"
import { AvailabilityGrid } from "@/components/sections/developers/availability-grid"
import { PageClosing } from "@/components/shared/page-closing"
import { PhoneFrame } from "@/components/shared/phone-frame"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

const STEPS = [
  { key: "s1", Icon: LayoutGridIcon },
  { key: "s2", Icon: RefreshCwIcon },
  { key: "s3", Icon: HistoryIcon },
] as const

const POINTS = [
  { key: "buildings", Icon: BuildingIcon },
  { key: "phone", Icon: SmartphoneIcon },
  { key: "free", Icon: UsersIcon },
] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "developers", "/developers")
}

/**
 * /developers (the Oct 2026 spec §6): the story first, almost verbatim —
 * flat 304, sold last week, and the buyer who walked — beside the grid that
 * ends it. Then the fix in three steps, what the developer can and cannot
 * see, and the one action.
 */
export default async function DevelopersPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("developers")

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
            <div className="text-lede text-muted-foreground mt-8 max-w-xl space-y-4 leading-relaxed">
              <p>{t("hero.p1")}</p>
              <p>{t("hero.p2")}</p>
              <p className="text-foreground">{t("hero.p3")}</p>
            </div>
          </div>
          <figure className="animate-hero-enter" style={{ "--hero-delay": "0.5s" } as React.CSSProperties}>
            <PhoneFrame>
              <AvailabilityGrid />
            </PhoneFrame>
            <figcaption className="text-muted-foreground mt-5 text-center text-sm">
              {t("hero.caption")}
            </figcaption>
          </figure>
        </div>
      </section>

      <Section width="default" innerClassName="pt-16 pb-12 sm:pt-24 sm:pb-16">
        <Reveal>
          <SectionHeading eyebrow={t("steps.eyebrow")} title={t("steps.title")} ledger={false} />
        </Reveal>
        <Reveal delay={0.1}>
          <ol className="mx-auto mt-12 grid max-w-5xl gap-4 md:grid-cols-3 md:gap-5">
            {STEPS.map(({ key, Icon }, index) => (
              <li key={key} className="glass flex h-full flex-col gap-3 rounded-2xl p-6">
                <span className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="bg-ice-veil text-foreground/90 flex size-10 items-center justify-center rounded-full"
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="text-muted-foreground text-sm">{index + 1}</span>
                </span>
                <h2 className="text-h3">{t(`steps.${key}.title`)}</h2>
                <p className="text-muted-foreground text-sm leading-relaxed">{t(`steps.${key}.body`)}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </Section>

      <Section width="narrow" innerClassName="pt-12 pb-12 sm:pt-16 sm:pb-16">
        <Reveal>
          <SectionHeading
            eyebrow={t("sees.eyebrow")}
            title={t("sees.title")}
            lede={t("sees.body")}
            ledger={false}
          />
          <ul className="mx-auto mt-10 flex max-w-2xl flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
            {POINTS.map(({ key, Icon }) => (
              <li key={key} className="glass flex items-center gap-3 rounded-full px-4 py-2.5 text-sm">
                <Icon aria-hidden="true" className="text-foreground/80 size-4 shrink-0" />
                {t(`sees.points.${key}`)}
                <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-[#5f8471]" />
              </li>
            ))}
          </ul>
        </Reveal>
      </Section>

      <PageClosing />
    </main>
  )
}
