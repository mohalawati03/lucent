import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"

import { ParallaxLayer } from "@/components/motion/parallax"
import { ContactNextSteps } from "@/components/sections/contact/next-steps"
import { SilkVeil } from "@/components/motion/silk-veil"
import { HERO_SHELL } from "@/components/shared/hero-shell"
import { ContactSection } from "@/components/sections/contact/contact-section"
import { Section } from "@/components/shared/section"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "contact", "/contact")
}

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <main id="main" className="flex-1">
      <Section className={`bg-aurora-hero overflow-hidden ${HERO_SHELL}`}>
        {/* oversized so the downward drift never reveals a seam */}
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <ContactSection />
      </Section>

      <ContactNextSteps />
    </main>
  )
}
