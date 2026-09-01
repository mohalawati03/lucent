import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { TextBlurReveal } from "@/components/motion/text-blur-reveal"
import { BrandStudio, type StudioLabels } from "@/components/sections/home/brand-studio"
import { Section } from "@/components/shared/section"

/**
 * "It never says Lucent. It says you." — the statement, then proof: a live
 * white-label studio. The visitor picks a palette; the branded preview of
 * the property platform morphs with it. All copy is resolved here (server)
 * and handed to the client island as plain labels.
 */
export async function HomeWhiteLabel() {
  const t = await getTranslations("home.whiteLabel")
  const products = await getTranslations("products")

  const labels: StudioLabels = {
    hint: t("studio.hint"),
    paletteLabel: t("studio.palette"),
    domain: t("studio.domain"),
    paletteNames: {
      sapphire: t("studio.palettes.sapphire"),
      violet: t("studio.palettes.violet"),
      emerald: t("studio.palettes.emerald"),
      amber: t("studio.palettes.amber"),
      rose: t("studio.palettes.rose"),
      graphite: t("studio.palettes.graphite"),
    },
    productName: products("property.name"),
  }

  return (
    <Section className="overflow-hidden">
      <div className="relative text-center">
        <TextBlurReveal text={t("title")} stagger={0.06} className="text-h1" />
        <Reveal delay={0.3}>
          <p className="text-lede text-muted-foreground mx-auto mt-8 max-w-xl text-balance">
            {t("body")}
          </p>
        </Reveal>
      </div>
      <Reveal delay={0.15} className="mt-16">
        <BrandStudio labels={labels} />
      </Reveal>
    </Section>
  )
}
