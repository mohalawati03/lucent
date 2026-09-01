import { getTranslations } from "next-intl/server"

import { Halo } from "@/components/motion/halo"
import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { StaggeredHeroText } from "@/components/sections/about/staggered-hero-text"
import { HERO_SHELL } from "@/components/shared/hero-shell"

/**
 * The company's own hero: silk behind the words and a single breathing
 * pool of the brand's light behind the title — presence without an emblem.
 */
export async function AboutHero() {
  const t = await getTranslations("about.heroSection")

  return (
    <section
      className={`bg-aurora-hero relative overflow-hidden ${HERO_SHELL}`}
    >
      {/* oversized so the downward drift never reveals a seam */}
      <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
        <SilkVeil />
      </ParallaxLayer>

      <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-20 text-center sm:px-6 sm:py-24">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {/* the pool of light recedes slower than the words on scroll-away */}
          <ParallaxLayer factor={0.25} fade className="absolute inset-0">
            <Halo className="animate-breathe opacity-70" />
          </ParallaxLayer>
        </div>
        <StaggeredHeroText text={t("title")} as="h1" className="text-h1 relative" />
        <p
          className="text-lede text-muted-foreground animate-hero-enter relative mt-6 max-w-2xl text-balance"
          style={{ "--hero-delay": "0.5s" } as React.CSSProperties}
        >
          {t("lede")}
        </p>
      </div>
    </section>
  )
}
