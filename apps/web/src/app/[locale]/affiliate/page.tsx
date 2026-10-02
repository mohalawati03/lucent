import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { WHATSAPP_HREF, WhatsAppGlyph } from "@/components/chat/whatsapp"
import { ParallaxLayer } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { SilkVeil } from "@/components/motion/silk-veil"
import { ReferralHeadline } from "@/components/sections/referral/headline"
import { ReferralTerms } from "@/components/sections/referral/terms"
import { HERO_SHELL } from "@/components/shared/hero-shell"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/routing"
import { partnersUrl } from "@/lib/demo"
import { pageMetadata } from "@/lib/metadata"

const STEPS = ["s1", "s2", "s3"] as const
const TERMS = ["t1", "t7", "t2", "t3", "t4", "t5", "t6"] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "referral", "/affiliate")
}

/**
 * The affiliate programme's front page (founder, 2026-09-27; at /affiliate
 * since the Oct 2026 spec, /referral redirects here). The offer is the
 * headline — up to 50 OMR for every client — and the terms are all here,
 * stated plainly, but folded beneath it rather than shouting over it. The
 * call to action opens the partner portal on its own host, in the visitor's
 * language.
 */
export default async function ReferralPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("referral")
  const closing = await getTranslations("common.closing")

  const signup = partnersUrl("signup", locale)
  const login = partnersUrl("login", locale)

  return (
    <main id="main" className="flex-1">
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
            title={<ReferralHeadline />}
            lede={t("hero.lede")}
            ledger={false}
          />
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
              <a href={signup}>{t("hero.cta")}</a>
            </Button>
            <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
              <a href={login}>{t("hero.signIn")}</a>
            </Button>
          </div>
        </div>
      </Section>

      <Section width="default" innerClassName="pt-16 pb-16 sm:pt-24 sm:pb-20">
        <Reveal>
          <SectionHeading eyebrow={t("how.eyebrow")} title={t("how.title")} ledger={false} />
        </Reveal>
        <ol className="mx-auto mt-12 grid max-w-4xl gap-4 md:grid-cols-3 md:gap-5">
          {STEPS.map((step, index) => (
            <li key={step} className="glass h-full rounded-2xl p-6 text-center">
              <span
                aria-hidden="true"
                className="bg-ice-veil text-foreground/90 mx-auto flex size-8 items-center justify-center rounded-full text-sm font-medium"
              >
                {index + 1}
              </span>
              <h2 className="text-h3 mt-4">{t(`how.${step}.title`)}</h2>
              <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                {t(`how.${step}.body`)}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      <Section width="narrow" innerClassName="pt-4 pb-16 sm:pb-20">
        <Reveal>
          <ReferralTerms
            title={t("terms.title")}
            items={TERMS.map((key) => ({ key, text: t(`terms.${key}`) }))}
          />
        </Reveal>
      </Section>

      <Section width="narrow" innerClassName="pt-4 pb-28 sm:pt-8 sm:pb-40">
        <Reveal>
          <div className="text-center">
            <p className="text-eyebrow text-lumen">{t("closing.eyebrow")}</p>
            <hr className="rule-shimmer rule-shimmer-animate mx-auto mt-3 w-16" aria-hidden="true" />
            <h2 className="text-h2 mt-6">{t("closing.title")}</h2>
            <p className="text-lede text-muted-foreground mx-auto mt-4 max-w-xl text-balance">
              {t("closing.body")}
            </p>
            <div className="mt-10 flex flex-col items-center gap-5">
              <Button variant="luminous" size="xl" asChild>
                <a href={signup}>{t("hero.cta")}</a>
              </Button>
              <p className="text-muted-foreground text-sm">
                {closing.rich("whatsapp", {
                  wa: (chunks) => (
                    <a
                      href={WHATSAPP_HREF}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="text-foreground inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"
                    >
                      <WhatsAppGlyph className="size-4" />
                      {chunks}
                    </a>
                  ),
                })}
              </p>
            </div>
          </div>
        </Reveal>
      </Section>
    </main>
  )
}
