import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { Accent } from "@/components/shared/accent"
import { ModuleBento } from "@/components/shared/module-bento"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Link } from "@/i18n/navigation"

/**
 * Bento of the platform's modules, then the one link that carries the visitor
 * on. The grid itself lives in ModuleBento, because the platform page shows
 * the same five modules and the two must not drift apart — the composition,
 * the copy and the hover photography are all described there.
 *
 * No tile links anywhere: the single "See the Platform" link under the grid
 * is the only way out of this section.
 */
export async function HomePortfolio() {
  const t = await getTranslations("home.portfolio")
  const cta = await getTranslations("common.cta")

  return (
    <Section id="platform">
      <Reveal>
        <SectionHeading
          title={t.rich("title", { accent: (chunks) => <Accent>{chunks}</Accent> })}
          lede={t("lede")}
        />
      </Reveal>

      <ModuleBento />

      <Reveal className="mt-12 text-center">
        <p className="text-muted-foreground text-balance">{t("closing")}</p>
        <Link
          href="/product"
          className="text-lumen group mt-4 inline-flex items-center gap-2 text-sm transition-opacity hover:opacity-80 focus-visible:opacity-80"
        >
          {cta("seeProperty")}
        </Link>
      </Reveal>
    </Section>
  )
}
