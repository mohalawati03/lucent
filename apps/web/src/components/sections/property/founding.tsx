import { Handshake, Lock, PenLine } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { FoundingSeal } from "@/components/sections/property/founding-seal"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

const BENEFITS = [
  { key: "shape", icon: PenLine },
  { key: "onboarding", icon: Handshake },
  { key: "pricing", icon: Lock },
] as const

/**
 * The heading is hand-rolled (not SectionHeading) so its rule can carry the
 * quiet shimmer of the founding-cohort moment.
 */
export async function PropertyFounding() {
  const t = await getTranslations("property.founding")
  const cta = await getTranslations("common.cta")

  return (
    <Section>
      <Reveal>
        <div className="text-center">
          <FoundingSeal text={t("eyebrow")} className="mb-8" />
          <p className="text-eyebrow text-lumen">{t("eyebrow")}</p>
          <hr className="rule-shimmer rule-shimmer-animate mx-auto mt-3 w-16" aria-hidden="true" />
          <h2 className="text-h2 mt-6">{t("title")}</h2>
          <p className="text-lede text-muted-foreground mx-auto mt-4 max-w-2xl text-balance">
            {t("body")}
          </p>
        </div>

        {/* md, not sm: three p-7 benefit cards at a 640px viewport crammed
            their copy; small tablets stack, md+ gets the row */}
        <StaggerGroup stagger={0.12} className="mt-14 grid gap-5 md:grid-cols-3">
          {BENEFITS.map(({ key, icon: Icon }, index) => (
            <StaggerItem key={key} preset="lucent">
              <div className="glass flex h-full flex-col items-center rounded-2xl p-7 text-center transition-transform duration-250 hover:-translate-y-[3px]">
                <span
                  className="bg-ice-veil text-ice card-float flex size-11 items-center justify-center rounded-xl"
                  style={{ "--float-delay": `${-1.6 * index}s` } as React.CSSProperties}
                  aria-hidden="true"
                >
                  <Icon className="size-5" />
                </span>
                <p className="font-heading mt-5 text-base leading-snug font-medium">
                  {t(`benefits.${key}.title`)}
                </p>
                <p className="text-muted-foreground mt-2 max-w-xs text-sm leading-relaxed">
                  {t(`benefits.${key}.body`)}
                </p>
              </div>
            </StaggerItem>
          ))}
        </StaggerGroup>

        <div className="mt-16 text-center">
          <Button variant="luminous" size="xl" asChild>
            <Link href="/contact">{cta("becomeFounding")}</Link>
          </Button>
        </div>
      </Reveal>
    </Section>
  )
}
