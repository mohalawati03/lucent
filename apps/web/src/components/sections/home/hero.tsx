import * as React from "react"

import { getTranslations } from "next-intl/server"

import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { Accent } from "@/components/shared/accent"
import { LaptopFrame } from "@/components/shared/laptop-frame"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/**
 * First viewport (the Oct 2026 spec §3.1): one platform to manage AND sell
 * property — the headline, one line of what it holds, the two actions (a
 * demo, the price), the price said out loud, and the product itself: the
 * cheque queue, in Arabic, on a laptop, in both languages of the site,
 * because a genuinely Arabic interface is the point being made.
 *
 * Over the site's silk, as every page opens. Text entrances stay CSS
 * keyframes (LCP-safe); the capture is the LCP image and loads eagerly.
 */
export async function HomeHero() {
  const t = await getTranslations("home.hero")

  return (
    <section className="bg-aurora-hero relative -mt-16 overflow-hidden pt-16">
      {/* oversized so the downward drift never reveals a seam */}
      <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
        <SilkVeil />
      </ParallaxLayer>

      <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center px-4 pt-14 pb-20 text-center sm:px-6 sm:pt-24 sm:pb-28">
        <h1
          className="text-display animate-hero-enter max-w-4xl font-extralight text-balance"
          style={{ "--hero-delay": "0.2s" } as React.CSSProperties}
        >
          {t.rich("title", { accent: (chunks) => <Accent>{chunks}</Accent> })}
        </h1>

        <p
          className="text-lede text-muted-foreground animate-hero-enter mt-7 max-w-2xl text-balance"
          style={{ "--hero-delay": "0.45s" } as React.CSSProperties}
        >
          {t("lede")}
        </p>

        {/* phones: two full-width actions, primary first; from sm the pair */}
        <div
          className="animate-hero-enter mt-10 flex w-full max-w-xs flex-col items-stretch gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:gap-4"
          style={{ "--hero-delay": "0.7s" } as React.CSSProperties}
        >
          <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
            <Link href="/demo">{t("demo")}</Link>
          </Button>
          <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
            <Link href="/pricing">{t("pricing")}</Link>
          </Button>
        </div>

        {/* each phrase is unbreakable and the separator is glued to the one
            before it, so a narrow screen wraps between phrases, never inside
            one ("no long / contract") */}
        <p
          className="text-muted-foreground animate-hero-enter mt-6 max-w-xl text-sm leading-7 text-balance"
          style={{ "--hero-delay": "0.85s" } as React.CSSProperties}
        >
          {t("line")
            .split(" · ")
            .map((phrase, index, all) => (
              <React.Fragment key={phrase}>
                <span className="whitespace-nowrap">
                  {phrase}
                  {index < all.length - 1 ? " ·" : null}
                </span>
                {/* the one legal break, outside the unbreakable phrase */}
                {index < all.length - 1 ? " " : null}
              </React.Fragment>
            ))}
        </p>

        <div
          className="animate-hero-enter mt-14 w-full sm:mt-20"
          style={{ "--hero-delay": "1s" } as React.CSSProperties}
        >
          <LaptopFrame
            src="/images/platform/hero-cheque-queue-ar.png"
            alt={t("visualAlt")}
            caption={t("caption")}
            priority
          />
        </div>
      </div>
    </section>
  )
}
