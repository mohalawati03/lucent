import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"
import { ArrowRightIcon } from "lucide-react"

import { ParallaxLayer } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { SilkVeil } from "@/components/motion/silk-veil"
import { PropertyPreview } from "@/components/sections/property/preview"
import { PageClosing } from "@/components/shared/page-closing"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Link } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

/* Every feature, grouped by module, each pointing at the page and section
   that explains it — the index the spec's /features asks for (§2). The
   platform-wide group has no page of its own, so it lists without links. */
const GROUPS = [
  {
    key: "rental",
    items: [
      ["cheques", "/rental#cheques"],
      ["contracts", "/rental#contracts"],
      ["units", "/rental#units"],
      ["commercial", "/rental#commercial"],
      ["expenses", "/rental#expenses"],
      ["ancillary", "/rental#ancillary-income"],
      ["statements", "/rental#owner-statements"],
      ["forSale", "/rental#units-for-sale"],
    ],
  },
  {
    key: "sales",
    items: [
      ["listings", "/sales#listings"],
      ["types", "/sales#property-types"],
      ["agents", "/sales#agents"],
      ["customers", "/sales#customers"],
      ["commissions", "/sales#commissions"],
    ],
  },
  {
    key: "portals",
    items: [
      ["ownerPortal", "/rental#owner-portal"],
      ["tenantPortal", "/rental#tenant-portal"],
      ["developerPortal", "/developers"],
    ],
  },
  {
    key: "platform",
    items: [
      ["arabic", null],
      ["brand", null],
      ["roles", null],
      ["maintenance", null],
      ["reports", null],
      ["alerts", null],
      ["payments", null],
      ["security", "/legal/sla"],
    ],
  },
] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "features", "/features")
}

/**
 * /features (the Oct 2026 spec §2): all features, both modules. The real
 * captures of the workspace first ("Watch it work"), then the whole list,
 * each item linked to where it is explained, and the one action. /product
 * redirects here.
 */
export default async function FeaturesPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("features")

  return (
    <main id="main" className="flex-1">
      <section className="bg-aurora-hero relative -mt-16 overflow-hidden pt-16">
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <div
          className="animate-hero-enter relative mx-auto w-full max-w-4xl px-4 pt-16 pb-10 text-center sm:px-6 sm:pt-28 sm:pb-14"
          style={{ "--hero-delay": "0.2s" } as React.CSSProperties}
        >
          <SectionHeading
            as="h1"
            eyebrow={t("hero.eyebrow")}
            title={t("hero.title")}
            lede={t("hero.lede")}
            ledger={false}
          />
          <p className="text-muted-foreground mt-6 text-sm">
            {t.rich("hero.demoLine", {
              demo: (chunks) => (
                <Link href="/live-demo" className="text-foreground font-medium underline-offset-4 hover:underline">
                  {chunks}
                </Link>
              ),
            })}
          </p>
        </div>
      </section>

      <PropertyPreview />

      <Section width="default" innerClassName="pt-12 pb-16 sm:pt-16 sm:pb-24">
        <Reveal>
          <SectionHeading eyebrow={t("index.eyebrow")} title={t("index.title")} ledger={false} />
        </Reveal>
        <Reveal delay={0.1}>
          <div className="mt-12 grid gap-5 md:grid-cols-2">
            {GROUPS.map((group) => (
              <section key={group.key} className="glass rounded-3xl p-6 sm:p-8">
                <h2 className="text-h3">{t(`index.groups.${group.key}`)}</h2>
                <ul className="mt-5 grid gap-2.5">
                  {group.items.map(([item, href]) => (
                    <li key={item} className="text-sm sm:text-base">
                      {href ? (
                        <Link
                          href={href}
                          className="group/item hover:text-lumen inline-flex items-center gap-2 transition-colors"
                        >
                          {t(`index.items.${item}`)}
                          <ArrowRightIcon
                            aria-hidden="true"
                            className="size-3.5 opacity-50 transition-opacity group-hover/item:opacity-100 rtl:-scale-x-100"
                          />
                        </Link>
                      ) : (
                        t(`index.items.${item}`)
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Reveal>
      </Section>

      <PageClosing />
    </main>
  )
}
