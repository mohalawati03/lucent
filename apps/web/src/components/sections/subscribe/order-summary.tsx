import { getTranslations } from "next-intl/server"

import { BorderBeam } from "@/components/motion/border-beam"
import { FreeInk } from "@/components/motion/free-ink"
import { SilkVeil } from "@/components/motion/silk-veil"
import {
  baisaToOmr,
  isBelowMinimum,
  totalBaisa,
  type PlanCycle,
} from "@/lib/checkout/plan"
import { WORKSPACE_ROOT_DOMAIN, type CheckoutDetails } from "@/lib/checkout/schema"
import { cn } from "@/lib/utils"

/**
 * The order, restated as THE CARD THE VISITOR CHOSE (founder: "make the
 * card selected same view on the first and second page... and maybe third
 * too"): the same glass, the same ice edge and glow, the same living
 * spark riding the border — and for the annual cycle, the same corner
 * bloom and hand-inked "two months free". A visitor who picked a card on
 * step one watches that exact card travel with them to payment, carrying
 * their details beneath a hairline as they add them.
 *
 * Server component; every figure arrives as a literal Western-digit string
 * and keeps dir="ltr" so nothing reorders under RTL. The ink renders in
 * its resting, already-drawn state here — the draw was step one's moment.
 */
export async function OrderSummary({
  plan,
  units,
  details,
}: {
  plan: PlanCycle
  units: number
  details?: CheckoutDetails
}) {
  const t = await getTranslations("subscribe.summary")
  const planT = await getTranslations("subscribe.plan")

  const amount = baisaToOmr(totalBaisa(plan, units))
  const annual = plan === "annual"
  /* whether the FLOOR, not the per-unit rate, set the total above — the rate
     row below reads "0.950 OMR per unit" and would mislead a small office
     straight into payment if the minimum went unsaid here too */
  const floored = isBelowMinimum(plan, units)

  const row = (label: string, value: React.ReactNode, ltr = false) => (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd dir={ltr ? "ltr" : undefined} className="text-end">
        {value}
      </dd>
    </div>
  )

  return (
    <div
      className={cn(
        "glass relative overflow-hidden rounded-2xl p-6 sm:p-8",
        "[--glass-edge:var(--ice)] shadow-[0_0_28px_-10px_var(--glow-1)]",
        /* the yearly order keeps step one's white ground */
        annual && "[--glass:var(--card)] dark:[--glass:oklch(0.26_0.018_252_/_42%)]"
      )}
    >
      {/* the same window onto the hero the yearly card wears on step one:
          the silk at hero scale, the card cropping a corner of it */}
      {annual && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] opacity-25 dark:opacity-15"
        >
          <span className="absolute -top-64 -left-40 block h-[56rem] w-[80rem]">
            <SilkVeil plain />
          </span>
        </span>
      )}
      {/* the same traveling beam that marked the chosen card on step one */}
      <BorderBeam className="z-10" />
      <div className="relative flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-h3">{t("title")}</h2>
        {annual && (
          <span className="text-sm">
            <FreeInk drawn reduced>
              {planT("annual.free")}
            </FreeInk>
          </span>
        )}
      </div>
      <dl className="relative mt-5 space-y-3 text-sm">
        {row(t("plan"), t(`cycle.${plan}`))}
        {row(t("rate"), t(`rateValue.${plan}`))}
        {row(t("units"), t("unitsValue", { count: String(units) }))}
      </dl>
      {/* the same quiet note step one showed, carried through to the last
          page before payment: at this count the minimum is the price, and
          the rate row above is not the whole story */}
      {floored ? (
        <p className="text-muted-foreground relative mt-2 text-xs">
          {t(`minimum.${plan}`)}
        </p>
      ) : null}
      <div className="border-border-subtle relative mt-5 flex items-baseline justify-between gap-4 border-t pt-4">
        <span className="text-sm font-medium">{t("total")}</span>
        <span className="text-end text-sm">
          {t.rich(`totalValue.${plan}`, {
            amount,
            f: (chunks) => (
              <span
                dir="ltr"
                className="font-heading text-foreground text-3xl font-light"
              >
                {chunks}
              </span>
            ),
          })}
        </span>
      </div>
      {/* the plan's one honest footnote: the monthly snapshot, or the
          10-for-12 year with its single renewal date */}
      <p className="text-muted-foreground relative mt-3 text-xs leading-relaxed">
        {t(`note.${plan}`)}
      </p>

      {details ? (
        <dl className="border-border-subtle relative mt-5 space-y-3 border-t pt-4 text-sm">
          {row(t("office"), details.officeName)}
          {row(
            t("workspace"),
            // a 63-char slug must wrap, not push the card wide
            <span className="break-all">
              {details.subdomain}.{WORKSPACE_ROOT_DOMAIN}
            </span>,
            true
          )}
          {row(t("contact"), details.contactName)}
          {row(t("email"), details.email, true)}
          {row(t("phone"), details.phone, true)}
        </dl>
      ) : null}
    </div>
  )
}
