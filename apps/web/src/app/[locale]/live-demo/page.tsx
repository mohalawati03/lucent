import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"
import {
  BriefcaseIcon,
  Building2Icon,
  ClipboardListIcon,
  CrownIcon,
  KeyRoundIcon,
} from "lucide-react"

import { ParallaxLayer } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { SilkVeil } from "@/components/motion/silk-veil"
import { DemoLaunch } from "@/components/sections/demo/launch"
import { HERO_SHELL } from "@/components/shared/hero-shell"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import type { Locale } from "@/i18n/routing"
import { demoBaseUrl, demoUrl } from "@/lib/demo"
import { pageMetadata } from "@/lib/metadata"

/* The five people the demo lets a visitor be — the picker's own roles and
   glyphs (apps/app demo-picker.tsx), so the page and the door agree. */
const ROLES = [
  { key: "owner", Icon: CrownIcon },
  { key: "manager", Icon: BriefcaseIcon },
  { key: "staff", Icon: ClipboardListIcon },
  { key: "landlord", Icon: Building2Icon },
  { key: "tenant", Icon: KeyRoundIcon },
] as const

const STEPS = ["s1", "s2", "s3"] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "demo", "/live-demo")
}

/**
 * THE LIVE DEMO'S FRONT PAGE (founder, 2026-09-28) — at /live-demo since the
 * Oct 2026 spec gave /demo to the demo-REQUEST form. /demo used to redirect
 * straight into the demo app, and the visitor sat on a frozen page while it
 * loaded. Now it is an ordinary page of the site — it opens at once, says
 * what the demo is and how it behaves, and the demo itself starts only when
 * the visitor presses "Open the live demo", which shows its own progress.
 *
 * While the visitor reads, the browser is already talking to the demo's
 * host (preconnect), so the press lands a little sooner.
 */
export default async function DemoPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("demo")

  const launch = {
    href: demoUrl(locale),
    label: t("hero.cta"),
    pendingLabel: t("hero.opening"),
  }

  return (
    <main id="main" className="flex-1">
      <link rel="preconnect" href={demoBaseUrl()} />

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
            lede={t("hero.lede")}
            ledger={false}
          />
          <div className="mt-10 flex flex-col items-center gap-3">
            <DemoLaunch {...launch} />
            <p className="text-muted-foreground text-sm">{t("hero.note")}</p>
          </div>
        </div>
      </Section>

      <Section width="default" innerClassName="pt-16 pb-16 sm:pt-24 sm:pb-20">
        <Reveal>
          <SectionHeading eyebrow={t("roles.eyebrow")} title={t("roles.title")} ledger={false} />
        </Reveal>
        <ul className="mx-auto mt-12 grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {/* On a phone each role is one compact row — the glyph beside its
              words — so five of them do not become a long scroll of tall
              cards; from sm up they stand as cards, glyph above. */}
          {ROLES.map(({ key, Icon }) => (
            <li key={key} className="glass flex h-full items-start gap-4 rounded-2xl p-5 sm:flex-col sm:gap-3">
              <span
                aria-hidden="true"
                className="bg-ice-veil text-foreground/90 flex size-10 shrink-0 items-center justify-center rounded-full"
              >
                <Icon className="size-5" />
              </span>
              <div className="flex min-w-0 flex-col gap-1 sm:gap-3">
                <h2 className="text-base font-medium">{t(`roles.${key}.title`)}</h2>
                <p className="text-muted-foreground text-sm leading-relaxed">{t(`roles.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section width="default" innerClassName="pt-4 pb-16 sm:pb-20">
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

      <Section width="narrow" innerClassName="pt-4 pb-28 sm:pt-8 sm:pb-40">
        <Reveal>
          <div className="text-center">
            <p className="text-eyebrow text-lumen">{t("closing.eyebrow")}</p>
            <hr className="rule-shimmer rule-shimmer-animate mx-auto mt-3 w-16" aria-hidden="true" />
            <h2 className="text-h2 mt-6">{t("closing.title")}</h2>
            <p className="text-lede text-muted-foreground mx-auto mt-4 max-w-xl text-balance">
              {t("closing.body")}
            </p>
            <div className="mt-10 flex justify-center">
              <DemoLaunch {...launch} />
            </div>
          </div>
        </Reveal>
      </Section>
    </main>
  )
}
