import { getTranslations } from "next-intl/server"

import { LucentMarkHero } from "@/components/motion/lucent-mark-hero"
import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { TypeRotator } from "@/components/motion/type-rotator"
import { Accent } from "@/components/shared/accent"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/**
 * First viewport — four elements over the silk: mark, one thin line of type,
 * one typing line of description, two actions. Text entrances stay CSS
 * keyframes (LCP-safe). Each element sits on its own parallax plane —
 * deeper layers (silk, mark) leave slower than the buttons, so the hero
 * pulls apart in depth as the visitor scrolls away.
 */
export async function HomeHero() {
  const t = await getTranslations("home.heroSection")
  const cta = await getTranslations("common.cta")
  const words = t("ledeWords")
    .split("|")
    .map((word) => `${word}.`)

  /* -mt-16 / pt-16 / +4rem min-height: the sticky header is 64px tall and
     carries NO background at the top of the page, so the hero starts UNDER it
     and the silk runs behind the bar unbroken. The padding hands those 64px
     straight back to the content box and the min-height grows by the same
     4rem, so the mark, the type and the section end land pixel-for-pixel
     where they did when the hero began below the bar. */
  return (
    /* 88svh below sm: at 94 the phone hero ran so deep that "Explore the
       platform" sat pinned to the screen's bottom edge (founder, second
       pass) — a shorter stage plus the heavier bottom padding below floats
       the whole composition clearly above the fold. Desktop keeps 94. */
    <section className="bg-aurora-hero relative -mt-16 flex min-h-[calc(88svh+4rem)] items-center overflow-hidden pt-16 sm:min-h-[calc(94svh+4rem)]">
      {/* oversized so the downward drift never reveals a seam */}
      <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
        <SilkVeil />
      </ParallaxLayer>

      {/* pb-44 below sm: the section centres its content, so the heavier
          bottom padding floats the whole hero up (~44px with the shorter
          phone stage above) — the founder twice: "make it start earlier" */}
      <div className="relative mx-auto flex w-full max-w-4xl flex-col items-center px-4 pt-14 pb-44 text-center sm:px-6 sm:pb-28">
        <ParallaxLayer factor={0.28} fade>
          <div className="relative flex items-center justify-center">
            {/* tracks the luminous CTA at REST: light = its navy pill fill,
                dark = its white pill fill (--foreground). The old dark value
                (--ice) happened to equal that button's HOVER tint, which is
                why the mark read a shade dim beside the resting button. */}
            <LucentMarkHero className="text-lumen dark:text-foreground relative size-16" />
          </div>
        </ParallaxLayer>

        <ParallaxLayer factor={0.18} fade>
          <h1
            /* mt-12 on phones: the 4rem gap under the mark read as dead air
               on a short viewport; sm restores the desktop's 4rem breath */
            className="text-display animate-hero-enter mt-12 font-extralight sm:mt-16"
            style={{ "--hero-delay": "0.55s" } as React.CSSProperties}
          >
            {/* the serif-italic accent (Arabic: Lumen, one weight lighter) —
                one translatable sentence, never split into fragments */}
            {t.rich("title", { accent: (chunks) => <Accent>{chunks}</Accent> })}
          </h1>
        </ParallaxLayer>

        <ParallaxLayer factor={0.1} fade>
          <p
            className="text-lede text-muted-foreground animate-hero-enter mt-7"
            style={{ "--hero-delay": "0.9s" } as React.CSSProperties}
          >
            {t("ledePrefix")}{" "}
            <TypeRotator words={words} className="text-foreground" />
          </p>
        </ParallaxLayer>

        <ParallaxLayer factor={0.04} fade>
          {/* phones get the professional stack: two full-width actions,
              primary first, capped at a hand's width — from sm they return
              to the side-by-side pair the desktop was designed around */}
          <div
            className="animate-hero-enter mx-auto mt-12 flex w-full max-w-xs flex-col items-stretch justify-center gap-3 sm:mt-14 sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:gap-4"
            style={{ "--hero-delay": "1.15s" } as React.CSSProperties}
          >
            <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
              <Link href="/subscribe">{cta("requestAccess")}</Link>
            </Button>
            <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
              <Link href="/product">{cta("explorePlatform")}</Link>
            </Button>
          </div>
        </ParallaxLayer>
      </div>
    </section>
  )
}
