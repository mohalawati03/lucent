import { getTranslations } from "next-intl/server"

import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { PricingLight } from "@/components/sections/property/pricing-light"
import { PricingStage } from "@/components/sections/property/pricing-stage"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

const INCLUDES = ["i1", "i2", "i3", "i4", "i5"] as const

/**
 * The signature moment in two acts: Act I is the sticky PricingStage (the
 * price condenses out of light on scroll); Act II lands as one staggered
 * group. overflow-clip, not overflow-hidden — a hidden overflow makes the
 * section a scroll container and position:sticky would pin to it instead
 * of the viewport.
 */
export async function PropertyPricing() {
  const t = await getTranslations("property.pricing")
  const subscribe = await getTranslations("subscribe")

  return (
    <Section
      id="pricing"
      /* the sticky stage must not sit inside a transformed wrapper */
      drift={false}
      className="grain overflow-clip"
      innerClassName="flex flex-col items-center text-center"
    >
      {/* The pre-pricing light, under the "Watch it work." section. The
          Parallax pass (44px drift + a scale settle) was technically
          scroll-linked yet read as static — a 30rem blur does not show a
          44px slide. PricingLight binds the layer's OPACITY and rise to its
          own transit of the viewport, so the light visibly kindles as the
          visitor scrolls toward the price. Only the glow moves; the sticky
          stage stays outside any transform. */}
      <PricingLight />

      <PricingStage />

      <StaggerGroup stagger={0.07} className="-mt-24 flex flex-col items-center sm:-mt-32">
        <StaggerItem>
          <ul className="flex max-w-3xl flex-wrap items-center justify-center gap-y-2">
            {INCLUDES.map((item, index) => (
              <li key={item} className="flex items-center">
                {index > 0 ? (
                  <span
                    aria-hidden="true"
                    className="bg-lumen/40 mx-3.5 size-1 rounded-full"
                  />
                ) : null}
                <span className="text-foreground/90 text-sm whitespace-nowrap">
                  {t(`includes.${item}`)}
                </span>
              </li>
            ))}
          </ul>
        </StaggerItem>

        <StaggerItem>
          <p className="text-muted-foreground mx-auto mt-8 max-w-2xl text-sm text-balance">
            {/* the founder's quiet emphasis on "two months free": a medium-
                weight ink span, one shade brighter than the fine print it
                sits in — nothing louder */}
            {t.rich("finePrint", {
              free: (chunks) => (
                <span className="text-foreground/85 font-medium">{chunks}</span>
              ),
            })}
          </p>
          <p className="text-muted-foreground/90 mx-auto mt-3 max-w-2xl text-xs text-balance">
            {t("billedIn")}
          </p>
        </StaggerItem>

        <StaggerItem className="mt-12">
          {/* the price hands over to the checkout it just described — the
              subscribe flow — while "Join us now" keeps its contact route
              everywhere else on the site */}
          <Button variant="luminous" size="xl" asChild>
            <Link href="/subscribe">{subscribe("pricingCta")}</Link>
          </Button>
        </StaggerItem>
      </StaggerGroup>
    </Section>
  )
}
