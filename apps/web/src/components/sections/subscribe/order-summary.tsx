import { getTranslations } from "next-intl/server"

import { BorderBeam } from "@/components/motion/border-beam"
import { FreeInk } from "@/components/motion/free-ink"
import { SilkVeil } from "@/components/motion/silk-veil"
import {
  baisaToOmr,
  TRIAL_DAYS,
  totalBaisa,
  type PlanCycle,
  type PlanKey,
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
 *
 * 0071: the order is a plan, a cycle and a flat price — nothing counted. A
 * free week reads "free for seven days, then" that price, with no card.
 */
export async function OrderSummary({
  plan,
  cycle,
  trial,
  details,
}: {
  plan: PlanKey
  cycle: PlanCycle
  trial: boolean
  details?: CheckoutDetails
}) {
  const t = await getTranslations("subscribe.summary")
  const planT = await getTranslations("subscribe.plan")

  const amount = baisaToOmr(totalBaisa(plan, cycle))
  const annual = cycle === "annual"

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
        <h2 className="text-h3">{trial ? t("titleTrial") : t("title")}</h2>
        {annual && (
          <span className="text-sm">
            <FreeInk drawn reduced>
              {planT("annual.free")}
            </FreeInk>
          </span>
        )}
      </div>
      <dl className="relative mt-5 space-y-3 text-sm">
        {row(t("plan"), t(`plans.${plan}`))}
        {row(t("billing"), t(`cycle.${cycle}`))}
        {trial ? row(t("trial"), t("trialValue", { days: String(TRIAL_DAYS) })) : null}
      </dl>
      <div className="border-border-subtle relative mt-5 flex items-baseline justify-between gap-4 border-t pt-4">
        <span className="text-sm font-medium">{trial ? t("then") : t("total")}</span>
        <span className="text-end text-sm">
          {t.rich(`totalValue.${cycle}`, {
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
      {/* the plan's one honest footnote: month by month, or the 10-for-12
          year with its refund window — and for the free week, no card */}
      <p className="text-muted-foreground relative mt-3 text-xs leading-relaxed">
        {trial ? t("note.trial") : t(`note.${cycle}`)}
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
