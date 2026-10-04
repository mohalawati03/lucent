import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { LucentMarkHero } from "@/components/motion/lucent-mark-hero"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link, redirect } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { gatewayMode, retrieveCharge } from "@/lib/checkout/gateway"
import { getPayPalOrder, paypalConfigured } from "@/lib/checkout/paypal"
import { nudgeProvision } from "@/lib/checkout/provision"
import { firstParam, isWorkspaceSlug, WORKSPACE_ROOT_DOMAIN } from "@/lib/checkout/schema"
import { pageMetadata } from "@/lib/metadata"

const NEXT_STEPS = ["s1", "s2", "s3"] as const
/* the free week's own order of things (0071): the invitation, the call that
   asks how the week went, and the subscription when they are ready */
const TRIAL_STEPS = ["t1", "t2", "t3"] as const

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
 *
 * THE FREE WEEK (0071) lands here from the details form with ?trial=1: no
 * payment to verify, its own words, and its own three next steps.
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

  const sp = await searchParams
  const tapId = firstParam(sp.tap_id)
  const paypalOrder = firstParam(sp.paypal_order)
  const freeWeek = firstParam(sp.trial) === "1"

  /* The workspace-address line's source depends on which world sent the
     visitor here: live mode reads it out of the VERIFIED charge's metadata
     below; stub mode carries it in the URL from the checkout's CTA. Either
     way it is display only — shown back to the visitor, trusted for
     nothing — so a malformed value simply doesn't render. */
  let workspaceSlug: string | null = null

  /* PAYPAL (0047): the return route already captured the order and nudged
     provisioning; this page only confirms with PayPal that the story is
     true before saying "Welcome", and reads the workspace address back off
     the order's own reference. An order that did not complete is somebody
     typing the URL — they start over. A PayPal blip fails open, as Tap's
     does, because bouncing a customer who just paid is the worse error. */
  if (freeWeek) {
    const querySlug = firstParam(sp.subdomain)
    if (querySlug && isWorkspaceSlug(querySlug)) {
      workspaceSlug = querySlug
    }
  } else if (paypalOrder && paypalConfigured()) {
    let incomplete = false
    try {
      const order = await getPayPalOrder(paypalOrder)
      if (!order.completed) incomplete = true
      else if (order.referenceId && isWorkspaceSlug(order.referenceId)) {
        workspaceSlug = order.referenceId
      }
    } catch (caught) {
      console.error("[checkout] PayPal verification failed — showing success:", paypalOrder, caught)
    }
    if (incomplete) {
      redirect({ href: "/subscribe", locale: locale as Locale })
    }
  } else if (tapId && gatewayMode() === "live") {
    /* redirect() works by THROWING, so it must live outside the try — a
       catch around it would swallow the navigation and render success
       anyway, the exact bug this gate exists to prevent. */
    let failed: Awaited<ReturnType<typeof retrieveCharge>> | null = null
    let captured: Awaited<ReturnType<typeof retrieveCharge>> | null = null
    try {
      const charge = await retrieveCharge(tapId)
      if (!charge.captured) {
        console.warn("[checkout] non-captured charge on success page:", tapId, charge.status)
        failed = charge
      } else {
        captured = charge
      }
    } catch (caught) {
      console.error("[checkout] charge verification failed — showing success:", tapId, caught)
    }
    if (failed) {
      redirect({
        href: {
          pathname: "/subscribe/checkout",
          query: {
            plan: failed.metadata.plan ?? "",
            cycle: failed.metadata.plan_cycle ?? "monthly",
            officeName: failed.metadata.office_name ?? "",
            subdomain: failed.metadata.subdomain ?? "",
            contactName: failed.customer.name,
            email: failed.customer.email,
            phone: failed.customer.phone,
            ...(failed.metadata.referral_code ? { ref: failed.metadata.referral_code } : {}),
            error: "payment",
          },
        },
        locale: locale as Locale,
      })
    }
    if (captured) {
      const metaSlug = captured.metadata.subdomain
      if (metaSlug && isWorkspaceSlug(metaSlug)) {
        workspaceSlug = metaSlug
      }

      /* The auto-provision handoff: a fire-safe nudge to the platform to
         provision this charge's workspace NOW instead of on the next sweep.
         Both envs absent means the seam isn't wired yet — skip silently.
         Whatever happens here the page renders success, and the platform's
         hourly checkout-notify cron sweeps Tap for captured charges no
         workspace was provisioned for — but a paid customer deserves one
         more try before leaning on that backstop, so a non-ok response is
         retried once after a short pause, and the final failure logs the
         tap_id the cron reconciles by. */
      await nudgeProvision({ tap_id: tapId })
    }
  } else if (gatewayMode() === "stub") {
    const querySlug = firstParam(sp.subdomain)
    if (querySlug && isWorkspaceSlug(querySlug)) {
      workspaceSlug = querySlug
    }
  }

  const t = await getTranslations("subscribe.success")
  const cta = await getTranslations("common.cta")

  return (
    <main id="main" className="flex-1">
      <Section
        drift={false}
        className="-mt-16 overflow-hidden pt-16"
        innerClassName="pt-20 pb-24 sm:pt-24 sm:pb-32"
      >
        <div className="animate-hero-enter flex flex-col items-center text-center">
          <LucentMarkHero className="text-primary dark:text-ice size-16" />
          <h1 className="text-h1 mt-8">{freeWeek ? t("trialTitle") : t("title")}</h1>
          <p className="text-lede text-muted-foreground mt-4 max-w-xl text-balance">
            {freeWeek ? t("trialBody") : t("body")}
          </p>
          {workspaceSlug ? (
            <p className="text-muted-foreground mt-4 max-w-xl text-sm leading-relaxed text-balance">
              {t.rich("workspace", {
                address: `${workspaceSlug}.${WORKSPACE_ROOT_DOMAIN}`,
                d: (chunks) => (
                  <span dir="ltr" className="text-foreground font-medium break-all">
                    {chunks}
                  </span>
                ),
              })}
            </p>
          ) : null}
        </div>

        {/* what happens next, in the order it happens — three quiet cards */}
        {/* md, not sm: three p-6 step cards at 640px crammed their copy;
            small tablets stack, md+ gets the row */}
        <StaggerGroup
          stagger={0.07}
          className="mx-auto mt-14 grid max-w-4xl gap-4 md:grid-cols-3 md:gap-5"
        >
          {(freeWeek ? TRIAL_STEPS : NEXT_STEPS).map((step, index) => (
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
