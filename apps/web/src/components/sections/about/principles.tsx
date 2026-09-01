import { getTranslations } from "next-intl/server"

import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { Reveal } from "@/components/motion/reveal"
import {
  PrincipleDemo,
  type PrincipleDemoKind,
} from "@/components/sections/about/principle-demos"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

const ITEMS: { key: string; demo: PrincipleDemoKind }[] = [
  { key: "mission", demo: "mission" },
  { key: "vision", demo: "vision" },
  { key: "values", demo: "values" },
]

/**
 * Mission, Vision, Values as living tiles — one quiet vignette each:
 * two pieces joining into one (mission), a sun rising over the horizon
 * (vision), and a balance beam settling level (values).
 */
export async function AboutPrinciples() {
  const t = await getTranslations("about.compass")

  return (
    <Section>
      <Reveal>
        <SectionHeading title={t("title")} />
      </Reveal>

      {/* md, not sm: at 640px three min-h-72 p-8 tiles were ~180px wide and
          the statements crammed; small tablets stack, md+ gets the row */}
      <StaggerGroup stagger={0.14} className="mt-16 grid gap-6 md:grid-cols-3">
        {ITEMS.map(({ key, demo }, index) => (
          <StaggerItem key={key} preset="lucent">
            <div className="glass flex h-full min-h-72 flex-col items-center gap-5 rounded-xl p-8 pt-10 text-center transition-transform duration-250 hover:-translate-y-[3px]">
              <PrincipleDemo kind={demo} index={index} />
              <div>
                <p className="text-eyebrow text-lumen">{t(`${key}.label`)}</p>
                <p className="text-muted-foreground mt-4 text-base leading-relaxed text-balance">
                  {t(`${key}.body`)}
                </p>
              </div>
            </div>
          </StaggerItem>
        ))}
      </StaggerGroup>
    </Section>
  )
}
