import { getTranslations } from "next-intl/server"

import { baisaToOmr, totalBaisa, type PlanCycle } from "@/lib/checkout/plan"
import type { CheckoutDetails } from "@/lib/checkout/schema"

/**
 * The order, stated plainly on glass: cycle, rate, count, total — and, once
 * the visitor has given them, the office details beneath a hairline. Server
 * component; every figure arrives as a literal Western-digit string and
 * keeps dir="ltr" so nothing reorders under RTL.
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

  const amount = baisaToOmr(totalBaisa(plan, units))

  const row = (label: string, value: React.ReactNode, ltr = false) => (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd dir={ltr ? "ltr" : undefined} className="text-end">
        {value}
      </dd>
    </div>
  )

  return (
    <div className="glass rounded-2xl p-6 sm:p-8">
      <h2 className="text-h3">{t("title")}</h2>
      <dl className="mt-5 space-y-3 text-sm">
        {row(t("plan"), t(`cycle.${plan}`))}
        {row(t("rate"), t(`rateValue.${plan}`))}
        {row(t("units"), t("unitsValue", { count: String(units) }))}
      </dl>
      <div className="border-border-subtle mt-5 flex items-baseline justify-between gap-4 border-t pt-4">
        <span className="text-sm font-medium">{t("total")}</span>
        <span className="text-end text-sm">
          {t.rich(`totalValue.${plan}`, {
            amount,
            f: (chunks) => (
              <span
                dir="ltr"
                className="font-heading text-foreground text-2xl font-light"
              >
                {chunks}
              </span>
            ),
          })}
        </span>
      </div>
      {/* the plan's one honest footnote: the monthly snapshot, or the
          10-for-12 year with its single renewal date */}
      <p className="text-muted-foreground/80 mt-3 text-xs leading-relaxed">
        {t(`note.${plan}`)}
      </p>

      {details ? (
        <dl className="border-border-subtle mt-5 space-y-3 border-t pt-4 text-sm">
          {row(t("office"), details.officeName)}
          {row(t("contact"), details.contactName)}
          {row(t("email"), details.email, true)}
          {row(t("phone"), details.phone, true)}
        </dl>
      ) : null}
    </div>
  )
}
