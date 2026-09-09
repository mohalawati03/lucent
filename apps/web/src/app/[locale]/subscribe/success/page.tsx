import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { LucentMarkHero } from "@/components/motion/lucent-mark-hero"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link, redirect } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { gatewayMode, retrieveCharge } from "@/lib/checkout/gateway"
import { firstParam } from "@/lib/checkout/schema"
import { pageMetadata } from "@/lib/metadata"

const NEXT_STEPS = ["s1", "s2", "s3"] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return {
    ...(await pageMetadata(locale as Locale, "subscribe.success", "/subscribe/success")),
    robots: { index: false, follow: false },
  }
}

/**
 * The end of the funnel, for both worlds: the stub flow lands here after
 * its request is recorded, and Tap's hosted page returns here after a live
 * charge. Deliberately stateless — what happens next is the same either
 * way: a workspace with their name, a call, an invoice.
 *
 * THE LIVE-MODE GATE: Tap sends DECLINED and CANCELLED customers to this
 * same redirect URL, with a tap_id appended. Before saying "Welcome" this
 * page asks Tap what actually happened and bounces anything short of
 * CAPTURED back to the checkout with its calm error note, the visitor's
 * details rebuilt from the charge itself. A Tap API blip fails OPEN with a
 * loud log — bouncing a customer who just paid is the worse error. Stub
 * arrivals carry no tap_id and skip all of this.
 */
export default async function SubscribeSuccessPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const tapId = firstParam((await searchParams).tap_id)
  if (tapId && gatewayMode() === "live") {
    /* redirect() works by THROWING, so it must live outside the try — a
       catch around it would swallow the navigation and render success
       anyway, the exact bug this gate exists to prevent. */
    let failed: Awaited<ReturnType<typeof retrieveCharge>> | null = null
    try {
      const charge = await retrieveCharge(tapId)
      if (!charge.captured) {
        console.warn("[checkout] non-captured charge on success page:", tapId, charge.status)
        failed = charge
      }
    } catch (caught) {
      console.error("[checkout] charge verification failed — showing success:", tapId, caught)
    }
    if (failed) {
      redirect({
        href: {
          pathname: "/subscribe/checkout",
          query: {
            plan: failed.metadata.plan_cycle ?? "monthly",
            units: failed.metadata.units ?? "",
            officeName: failed.metadata.office_name ?? "",
            contactName: failed.customer.name,
            email: failed.customer.email,
            phone: failed.customer.phone,
            error: "payment",
          },
        },
        locale: locale as Locale,
      })
    }
  }

  const t = await getTranslations("subscribe.success")
  const cta = await getTranslations("common.cta")

  return (
    <main id="main" className="flex-1">
      <Section
        drift={false}
        className="bg-aurora-hero -mt-16 overflow-hidden pt-16"
        innerClassName="pt-20 pb-24 sm:pt-24 sm:pb-32"
      >
        <div className="animate-hero-enter flex flex-col items-center text-center">
          <LucentMarkHero className="text-primary dark:text-ice size-16" />
          <h1 className="text-h1 mt-8">{t("title")}</h1>
          <p className="text-lede text-muted-foreground mt-4 max-w-xl text-balance">
            {t("body")}
          </p>
        </div>

        {/* what happens next, in the order it happens — three quiet cards */}
        {/* md, not sm: three p-6 step cards at 640px crammed their copy;
            small tablets stack, md+ gets the row */}
        <StaggerGroup
          stagger={0.07}
          className="mx-auto mt-14 grid max-w-4xl gap-4 md:grid-cols-3 md:gap-5"
        >
          {NEXT_STEPS.map((step, index) => (
            <StaggerItem key={step} className="h-full">
              <div className="glass h-full rounded-2xl p-6 text-center">
                <span
                  className="bg-ice-veil text-foreground/90 mx-auto flex size-8 items-center justify-center rounded-full text-sm font-medium"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <h2 className="text-h3 mt-4">{t(`next.${step}.title`)}</h2>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                  {t(`next.${step}.body`)}
                </p>
              </div>
            </StaggerItem>
          ))}
        </StaggerGroup>

        <div className="mt-12 flex flex-wrap items-center justify-center gap-3">
          <Button variant="luminous" size="xl" asChild>
            <Link href="/">{cta("returnHome")}</Link>
          </Button>
          {/* outline, matching the homepage's secondary CTA — the borderless
              ghost read as plain text next to the filled button (founder) */}
          <Button variant="outline" size="xl" asChild>
            <Link href="/product">{cta("explorePlatform")}</Link>
          </Button>
        </div>
      </Section>
    </main>
  )
}
