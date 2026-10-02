import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { StatementCard } from "@/components/sections/rental/statement-card"
import { FeatureSection } from "@/components/shared/feature-section"
import { LaptopFrame } from "@/components/shared/laptop-frame"
import { PageClosing } from "@/components/shared/page-closing"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

/* The spec's order (§4), with the anchors the home page's features link to.
   `fresh` marks the features new in the Oct 2026 product update. */
const SECTIONS = [
  { key: "cheques", id: "cheques" },
  { key: "contracts", id: "contracts" },
  { key: "units", id: "units" },
  { key: "commercial", id: "commercial", fresh: true },
  { key: "expenses", id: "expenses", fresh: true },
  { key: "ancillary", id: "ancillary-income", fresh: true },
  { key: "statements", id: "owner-statements", statement: true },
  { key: "ownerPortal", id: "owner-portal" },
  { key: "tenantPortal", id: "tenant-portal" },
  { key: "forSale", id: "units-for-sale", fresh: true },
] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "rental", "/rental")
}

/**
 * /rental (the Oct 2026 spec §4): the rental management module, led by what
 * it was built around — post-dated cheques — and then everything else an
 * office runs on, in the spec's order, ending on the one action.
 */
export default async function RentalPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("rental")
  const common = await getTranslations("common")
  const closing = await getTranslations("common.closing")

  return (
    <main id="main" className="flex-1">
      <section className="bg-aurora-hero relative -mt-16 overflow-hidden pt-16">
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center px-4 pt-14 pb-16 text-center sm:px-6 sm:pt-24 sm:pb-20">
          <div className="animate-hero-enter" style={{ "--hero-delay": "0.2s" } as React.CSSProperties}>
            <p className="text-eyebrow text-lumen">{t("hero.eyebrow")}</p>
            <hr className="rule-shimmer rule-shimmer-animate mx-auto mt-3 w-16" aria-hidden="true" />
            <h1 className="text-h1 mx-auto mt-6 max-w-3xl text-balance">{t("hero.title")}</h1>
            <p className="text-lede text-muted-foreground mx-auto mt-6 max-w-2xl text-balance">{t("hero.lede")}</p>
            <div className="mt-9 flex justify-center">
              <Button variant="luminous" size="xl" asChild>
                <Link href="/demo">{closing("cta")}</Link>
              </Button>
            </div>
          </div>
          <div className="animate-hero-enter mt-14 w-full sm:mt-16" style={{ "--hero-delay": "0.5s" } as React.CSSProperties}>
            <LaptopFrame
              src={locale === "ar" ? "/images/platform/hero-cheque-queue-ar.png" : "/images/platform/cheque-queue-en.png"}
              alt={t("hero.visualAlt")}
              caption={t("hero.caption")}
              priority
            />
          </div>
        </div>
      </section>

      {SECTIONS.map((section, index) => {
        const base = `sections.${section.key}` as const
        const points = t.has(`${base}.points`) ? (t.raw(`${base}.points`) as string[]) : undefined
        const quote = t.has(`${base}.quote`) ? t(`${base}.quote`) : undefined
        return (
          <FeatureSection
            key={section.key}
            id={section.id}
            index={index + 1}
            title={t(`${base}.title`)}
            body={t(`${base}.body`)}
            points={points}
            quote={quote}
            newLabel={"fresh" in section && section.fresh ? common("new") : undefined}
            aside={"statement" in section && section.statement ? <StatementCard /> : undefined}
            flip={index % 2 === 1}
          />
        )
      })}

      <PageClosing />
    </main>
  )
}
