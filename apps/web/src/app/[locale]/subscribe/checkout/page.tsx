import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { LucentMark } from "@/components/brand/logo"
import { CardPayment } from "@/components/sections/subscribe/card-payment"
import { OrderSummary } from "@/components/sections/subscribe/order-summary"
import { SubscribeSteps } from "@/components/sections/subscribe/steps"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Button } from "@/components/ui/button"
import { Link, redirect } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { recordAndAttach } from "@/lib/checkout/attach"
import { gatewayMode } from "@/lib/checkout/gateway"
import { baisaToUsdCents, paypalConfigured, usdFromCents } from "@/lib/checkout/paypal"
import { totalBaisa } from "@/lib/checkout/plan"
import {
  checkoutRequestSchema,
  firstParam,
  planSelectionSchema,
  selectionQuery,
} from "@/lib/checkout/schema"
import { pageMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return {
    ...(await pageMetadata(locale as Locale, "subscribe.checkout", "/subscribe/checkout")),
    robots: { index: false, follow: false },
  }
}

/**
 * Step three — the payment step. The whole request arrives in the URL and
 * is re-validated here; then the page asks the gateway module which world
 * it lives in:
 *
 * - STUB (TAP_SECRET_KEY absent): the honest card. The request is recorded
 *   into checkout_requests right here during render, and the visitor is
 *   told plainly that payments open soon and a person follows up within one
 *   business day. A refresh may record the request twice — accepted: rows
 *   are cheap, a founder reads them by hand, and no visitor is ever blocked
 *   on a dedupe.
 * - LIVE (the key exists): the summary stands beside CardPayment, which
 *   mounts Tap's tokenising card fields inside this page — the visitor
 *   types their card on lucentsuite.com and never leaves it, unless the
 *   card needs a 3-D Secure challenge or the SDK cannot load, in which
 *   case Tap's own page takes the last step. No code changes on the day
 *   the key lands — this branch is already the seam.
 */
export default async function SubscribeCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const sp = await searchParams
  const raw = {
    plan: firstParam(sp.plan),
    cycle: firstParam(sp.cycle),
    trial: firstParam(sp.trial),
    officeName: firstParam(sp.officeName),
    subdomain: firstParam(sp.subdomain),
    contactName: firstParam(sp.contactName),
    email: firstParam(sp.email),
    phone: firstParam(sp.phone),
    ref: firstParam(sp.ref),
  }

  const parsed = checkoutRequestSchema.safeParse(raw)
  // A free week has no payment step (0071): its details form starts it.
  if (!parsed.success || parsed.data.trial) {
    // Send a broken link back to the deepest step its params still support.
    const planOnly = planSelectionSchema.safeParse({ plan: raw.plan, cycle: raw.cycle, trial: raw.trial })
    redirect({
      href: planOnly.success
        ? { pathname: "/subscribe/details", query: selectionQuery(planOnly.data) }
        : "/subscribe",
      locale,
    })
  }
  const request = parsed.data!
  const { plan, cycle } = request

  const stubbed = gatewayMode() === "stub"
  if (stubbed) {
    // Never throws — degrades to a server log line if the table (another
    // agent's migration) hasn't landed yet. The visitor's path is identical
    // either way.
    await recordAndAttach(request, locale)
  }

  const errorParam = firstParam(sp.error)
  const payFailed = errorParam === "payment"
  const paypalCancelled = errorParam === "paypal"

  /* PayPal (0047) rides beside the card whenever its keys are set. It cannot
     settle in rial, so the dollar figure at the peg is worked out here, on
     the server, from the same integer baisa the summary prints — and shown
     before anyone clicks. */
  const paypal = paypalConfigured()
    ? { usd: usdFromCents(baisaToUsdCents(totalBaisa(plan, cycle))) }
    : null

  const t = await getTranslations("subscribe")

  return (
    <main id="main" className="flex-1">
      <Section
        drift={false}
        className="-mt-16 overflow-hidden pt-16"
        innerClassName="pt-14 pb-10 sm:pt-16 sm:pb-12"
      >
        <div className="animate-hero-enter">
          <SubscribeSteps
            current={3}
            labels={[t("steps.plan"), t("steps.details"), t("steps.payment")]}
          />
          <SectionHeading
            as="h1"
            eyebrow={t("checkout.eyebrow")}
            title={t("checkout.title")}
            ledger={false}
            className="mt-10"
          />
        </div>
      </Section>

      <Section innerClassName="pt-2 pb-24 sm:pt-4 sm:pb-32">
        <div className="mx-auto grid max-w-4xl items-start gap-8 lg:grid-cols-2 lg:gap-10">
          <OrderSummary plan={plan} cycle={cycle} trial={false} details={request} />

          {stubbed ? (
            /* the honest card: no imitation checkout, no dead form — the
               truth of where payments stand, and what happens instead */
            <div className="glass halo-breathe rounded-2xl p-6 text-center sm:p-8">
              {/* the mark above the promise — the same star that greets the
                  visitor on the success page, small here */}
              <LucentMark className="text-lumen mx-auto size-8" />
              <p className="text-eyebrow text-lumen mt-5">{t("checkout.stub.eyebrow")}</p>
              <hr className="rule-shimmer rule-shimmer-once mx-auto mt-3 w-16" aria-hidden="true" />
              <h2 className="text-h3 mt-6">{t("checkout.stub.title")}</h2>
              <p className="text-muted-foreground mt-3 text-sm leading-relaxed text-balance">
                {t("checkout.stub.body")}
              </p>
              <div className="mt-8">
                <Button variant="luminous" size="xl" asChild>
                  {/* the chosen address rides along so the success page can
                      show it back — display only, never trusted for more */}
                  <Link
                    href={{
                      pathname: "/subscribe/success",
                      query: { subdomain: request.subdomain },
                    }}
                  >
                    {t("checkout.stub.cta")}
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            /* the live card wears the SAME dress as the stub it replaces —
               mark, eyebrow, drawn rule, heading — so the last step of the
               funnel does not fall to a bare form on a blank pane. The
               sentence that says what happens next sits between the heading
               and the card fields, mid-card, rather than orphaned beneath.
               The card itself is entered HERE: CardPayment mounts Tap's
               tokenising fields inside this pane and only falls back to the
               hosted page when the SDK cannot serve the visitor. */
            <div className="glass halo-breathe rounded-2xl p-6 text-center sm:p-8">
              <LucentMark className="text-lumen mx-auto size-8" />
              <p className="text-eyebrow text-lumen mt-5">{t("checkout.pay.eyebrow")}</p>
              <hr className="rule-shimmer rule-shimmer-once mx-auto mt-3 w-16" aria-hidden="true" />
              <h2 className="text-h3 mt-6">{t("checkout.pay.title")}</h2>
              {payFailed ? (
                <p role="alert" className="text-destructive mt-4 text-sm leading-relaxed">
                  {t("checkout.payError")}
                </p>
              ) : paypalCancelled ? (
                <p role="status" className="text-muted-foreground mt-4 text-sm leading-relaxed">
                  {t("checkout.paypalCancelled")}
                </p>
              ) : null}
              <p className="text-muted-foreground mt-3 text-sm leading-relaxed text-balance">
                {t("checkout.pay.cardBody")}
              </p>
              <div className="mt-8">
                <CardPayment request={request} paypal={paypal} />
              </div>
            </div>
          )}
        </div>
      </Section>
    </main>
  )
}
