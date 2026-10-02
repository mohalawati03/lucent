import { getTranslations } from "next-intl/server"

import { ParallaxLayer } from "@/components/motion/parallax"
import { HERO_SHELL } from "@/components/shared/hero-shell"
import { SilkVeil } from "@/components/motion/silk-veil"
import { PropertyHeroChips } from "@/components/sections/property/property-hero-chips"
import { Accent } from "@/components/shared/accent"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/**
 * The system's own hero: silk behind the words, and the seven chips —
 * audiences and modules — turning on their two orbits around the headline.
 * The orbital sky the founder chose lives in the footer now, at their call;
 * this page opens in the page's own light again.
 */
export async function PropertyHero() {
  const t = await getTranslations("property.heroSection")
  const audiences = await getTranslations("property.audiences")
  const features = await getTranslations("property.features")
  const cta = await getTranslations("common.cta")

  const labels = {
    managers: {
      title: audiences("managers.title"),
      body: audiences("managers.body"),
    },
    owners: {
      title: audiences("owners.title"),
      body: audiences("owners.body"),
    },
    tenants: {
      title: audiences("tenants.title"),
      body: audiences("tenants.body"),
    },
    /* the module chips reuse the platform's own feature copy — the same
       sentences the page goes on to make in full, so nothing here is a
       second, competing description of the same thing */
    ...Object.fromEntries(
      (["units", "rent", "maintenance", "statements"] as const).map((key) => [
        key,
        { title: features(`${key}.title`), body: features(`${key}.body`) },
      ])
    ),
  }

  return (
    <section
      /* one step taller than the shared shell from lg: the chip orbits carry a
         23rem vertical radius now, and the shell height would clip the top of
         every lap */
      className={`bg-aurora-hero relative overflow-hidden ${HERO_SHELL} lg:min-h-[calc(86svh+4rem)]`}
    >
      {/* oversized so the downward drift never reveals a seam */}
      <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
        <SilkVeil />
      </ParallaxLayer>
      <PropertyHeroChips labels={labels} />

      <ParallaxLayer factor={0.15} fade>
      <div className="relative mx-auto flex w-full max-w-4xl flex-col items-center px-4 py-20 text-center sm:px-6 sm:py-24">
        <div
          className="animate-hero-enter flex flex-col items-center"
          style={{ "--hero-delay": "0.1s" } as React.CSSProperties}
        >
          <p className="text-eyebrow text-lumen text-balance">{t("eyebrow")}</p>
          <hr className="rule-shimmer rule-shimmer-animate mt-3 w-16" aria-hidden="true" />
        </div>

        <h1
          className="text-h1 animate-hero-enter mt-8"
          style={{ "--hero-delay": "0.3s" } as React.CSSProperties}
        >
          {t.rich("title", { accent: (chunks) => <Accent>{chunks}</Accent> })}
        </h1>

        <p
          className="text-lede text-muted-foreground animate-hero-enter mt-6 max-w-2xl text-balance"
          style={{ "--hero-delay": "0.5s" } as React.CSSProperties}
        >
          {t("lede")}
        </p>

        {/* phone: the two actions stack full width (hand-sized cap);
            sm restores the side-by-side pair */}
        <div
          className="animate-hero-enter mx-auto mt-10 flex w-full max-w-xs flex-col items-stretch justify-center gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:items-center"
          style={{ "--hero-delay": "0.7s" } as React.CSSProperties}
        >
          <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
            <Link href="/subscribe">{cta("requestAccess")}</Link>
          </Button>
          <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
            <a href="#pricing">{cta("seePricing")}</a>
          </Button>
        </div>
        {/* the live demo, as a quiet line under the pair rather than a third
            button competing with them */}
        <p
          className="animate-hero-enter text-muted-foreground mt-5 text-sm"
          style={{ "--hero-delay": "0.8s" } as React.CSSProperties}
        >
          {t.rich("demoLine", {
            demo: (chunks) => (
              <Link
                href="/live-demo"
                className="text-foreground font-medium underline-offset-4 hover:underline"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
      </ParallaxLayer>
    </section>
  )
}
