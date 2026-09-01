import { ArrowRight } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { Parallax } from "@/components/motion/parallax"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { FramedImage } from "@/components/shared/framed-image"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/**
 * Overlapping depth — the image slot drifts on parallax toward the end
 * side while a glass copy panel overlaps it from the start side (z-lifted,
 * logical offsets so RTL mirrors for free). On mobile the panel stacks
 * cleanly above the image with no overlap.
 */
export async function HomeFlagship() {
  const t = await getTranslations("home.flagship")
  const cta = await getTranslations("common.cta")

  return (
    <Section>
      <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-0">
        <StaggerGroup className="glass relative z-10 rounded-2xl p-8 lg:col-span-5 lg:col-start-1 lg:row-start-1 lg:-me-20">
          <StaggerItem>
            <p className="text-eyebrow text-lumen">{t("eyebrow")}</p>
          </StaggerItem>
          <StaggerItem>
            <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
          </StaggerItem>
          <StaggerItem preset="lucent">
            <h2 className="text-h2 mt-6">{t("title")}</h2>
          </StaggerItem>
          <StaggerItem>
            <p className="text-lede text-muted-foreground mt-5 max-w-xl">{t("body")}</p>
          </StaggerItem>
          <StaggerItem>
            {/* phone: the pair stacks full width inside the glass panel;
                sm restores the row */}
            <div className="mt-9 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-4">
              <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
                <Link href="/product" className="group">
                  {cta("explorePlatform")}
                  <ArrowRight className="rtl:-scale-x-100 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
                </Link>
              </Button>
              <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
                <Link href="/product#pricing">{cta("seePricing")}</Link>
              </Button>
            </div>
          </StaggerItem>
        </StaggerGroup>

        <Parallax
          y={28}
          scaleFrom={1.04}
          className="lg:col-span-7 lg:col-start-6 lg:row-start-1"
        >
          <FramedImage
            src="/images/flagship-property-preview.jpg"
            alt={t("imageAlt")}
            width={1448}
            height={1086}
            sizes="(min-width: 1024px) 58vw, 100vw"
            /* no ledger rule under this frame: the panel overlaps the picture
               from the inline-start side, and the hairline shelf read as a
               stray line hanging off the composition rather than as the shelf
               it is elsewhere. The frame closes on its own border here. */
          />
        </Parallax>
      </div>
    </Section>
  )
}
