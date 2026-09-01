import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { ModuleBento } from "@/components/shared/module-bento"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

/**
 * The system's capabilities, as the SAME bento the home page shows.
 *
 * This section used to run its own composition — a 2×2 anchor cell with a
 * bulleted list inside it, four small tiles, and a full-width brand finale —
 * against the home page's five-shape grid. Two grids, two sets of copy, one
 * claim. They are now one component: only the heading above it belongs to
 * this page. See ModuleBento for the composition and the photography.
 */
export async function PropertyFeaturePillars() {
  const t = await getTranslations("property.features")

  return (
    <Section innerClassName="pt-6 sm:pt-10">
      <Reveal>
        <SectionHeading title={t("title")} />
      </Reveal>

      <ModuleBento />
    </Section>
  )
}
