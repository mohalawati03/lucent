import * as React from "react"

import { getTranslations } from "next-intl/server"

import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { PricingCompare } from "@/components/sections/property/pricing-compare"
import { ArchivedProof, PricingExamples } from "@/components/sections/property/pricing-extras"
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

      <StaggerGroup stagger={0.07} className="-mt-8 flex w-full flex-col items-center sm:-mt-32">
        <StaggerItem className="w-full">
          {/* The features are one centred LINE OF TEXT, not a measured flex
              row (founder, fourth time on the dots). Each feature is an
              unbreakable span; each dot is glued to the feature BEFORE it
              with a no-break space, so a wrapped line may END on a dot but
              can never OPEN with one - the position that broke the centring
              and started this saga. Text-flow centring is the browser's own
              and cannot flicker, and the dots exist on every device because
              they are ink, not layout. */}
          <p className="text-foreground/90 mx-auto w-full max-w-3xl text-center text-sm leading-8">
            {INCLUDES.map((item, index) => (
              <React.Fragment key={item}>
                {index > 0 ? (
                  /* the separator carries REAL spaces - JSX children on their
                     own lines emit none, which glued the whole row into one
                     unbreakable 1400px run that the phone centre-clipped. The
                     no-break space binds the dot to the feature BEFORE it;
                     the plain space after it is the one legal wrap point, so
                     a line may end on a dot and can never begin with one. */
                  <span aria-hidden="true" className="text-lumen/50 px-1">
                    {"\u00A0\u00B7 "}
                  </span>
                ) : null}
                <span className="whitespace-nowrap">{t(`includes.${item}`)}</span>
              </React.Fragment>
            ))}
          </p>
        </StaggerItem>

        {/* The pricing update's three additions (founder doc §6, 2026-10-04:
            "you see what's better and do"): the archived-units input that
            computes to zero, the worked examples at today's figures, and the
            comparison on what Lucent does — never on being cheaper. Below the
            stage, so its choreography is untouched. */}
        <StaggerItem className="mt-10 flex w-full flex-col gap-5 text-start">
          <ArchivedProof />
          <PricingExamples />
          <PricingCompare />
        </StaggerItem>

        <StaggerItem className="w-full">
          {/* the vacancy reframe (founder, 2026-10-04): an empty unit is the
              one costing money, which is what the platform watches */}
          <p className="text-foreground/85 mx-auto mt-8 w-full max-w-2xl text-sm text-balance">
            {t("vacancy")}
          </p>
          <p className="text-muted-foreground mx-auto mt-3 w-full max-w-2xl text-sm text-balance">
            {/* the founder's quiet emphasis on "two months free": a medium-
                weight ink span, one shade brighter than the fine print it
                sits in — nothing louder */}
            {t.rich("finePrint", {
              free: (chunks) => (
                <span className="text-foreground/85 font-medium">{chunks}</span>
              ),
            })}
          </p>
          <p className="text-muted-foreground mx-auto mt-3 w-full max-w-2xl text-xs text-balance">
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
