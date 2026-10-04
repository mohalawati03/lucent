import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { FaqBoard, type FaqGroup } from "@/components/sections/faq/faq-board"
import { JsonLd } from "@/components/shared/json-ld"
import { HERO_SHELL } from "@/components/shared/hero-shell"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

/** the groups and their questions, in the order they are answered: what the
    platform is, who else touches it, what it costs, whether it is safe, and
    how to begin — so the last group still hands over to the closing action */
const GROUPS: { key: string; questions: string[] }[] = [
  { key: "product", questions: ["q1", "q2", "q3", "q4", "q5"] },
  { key: "portals", questions: ["q1", "q2", "q3", "q4", "q5"] },
  { key: "pricing", questions: ["q1", "q6", "q7", "q11", "q2", "q8", "q9", "q10", "q3", "q4", "q5"] },
  { key: "data", questions: ["q1", "q2", "q3", "q4"] },
  { key: "start", questions: ["q1", "q2", "q3", "q4", "q5"] },
]

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "faq", "/faq")
}

export default async function FaqPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const t = await getTranslations("faq")

  const groups: FaqGroup[] = GROUPS.map(({ key, questions }) => ({
    key,
    label: t(`groups.${key}.label`),
    questions,
  }))

  /* every question and answer, offered to search engines as structured data */
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: GROUPS.flatMap(({ key, questions }) =>
      questions.map((question) => ({
        "@type": "Question",
        name: t(`groups.${key}.items.${question}.q`),
        acceptedAnswer: {
          "@type": "Answer",
          text: t(`groups.${key}.items.${question}.a`),
        },
      }))
    ),
  }

  return (
    <main id="main" className="flex-1">
      <JsonLd data={faqJsonLd} />

      <Section
        drift={false}
        className={`bg-aurora-hero overflow-hidden ${HERO_SHELL}`}
        innerClassName="py-20 sm:py-24"
      >
        {/* oversized so the downward drift never reveals a seam */}
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <div className="animate-hero-enter relative">
          <SectionHeading
            as="h1"
            title={t("heroSection.title")}
            lede={t("heroSection.lede")}
            ledger={false}
          />
        </div>
      </Section>

      <Section width="default" innerClassName="pt-16 pb-24 sm:pt-24 sm:pb-32">
        {/* the list opens with its own heading — landing straight on the
            first question read as a page missing its title */}
        <Reveal>
          <SectionHeading eyebrow={t("list.eyebrow")} title={t("list.title")} ledger={false} />
        </Reveal>
        <FaqBoard groups={groups} />
      </Section>

      {/* the closing — open, not boxed: the same eyebrow / shimmer rule /
          heading / luminous action the founding section and the other page
          closings wear, so the page ends in the site's own voice */}
      <Section width="narrow" innerClassName="pt-4 pb-28 sm:pt-8 sm:pb-40">
        <Reveal>
          <div className="text-center">
            <p className="text-eyebrow text-lumen">{t("closing.eyebrow")}</p>
            <hr
              className="rule-shimmer rule-shimmer-animate mx-auto mt-3 w-16"
              aria-hidden="true"
            />
            <h2 className="text-h2 mt-6">{t("closing.title")}</h2>
            <p className="text-lede text-muted-foreground mx-auto mt-4 max-w-xl text-balance">
              {t("closing.body")}
            </p>
            <div className="mt-10">
              <Button variant="luminous" size="xl" asChild>
                <Link href="/contact">{t("closing.cta")}</Link>
              </Button>
            </div>
          </div>
        </Reveal>
      </Section>
    </main>
  )
}
