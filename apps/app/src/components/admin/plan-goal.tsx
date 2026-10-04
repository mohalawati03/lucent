import { getTranslations } from "next-intl/server"

import { Meter } from "@/components/property/dashboard/kpi/graphics"
import type { Locale } from "@/i18n/config"
import { formatMoney, formatNumber, formatPercent } from "@/lib/format"

import type { BusinessSummary } from "./data"

/**
 * TOWARD 800 OMR A MONTH (0071, the doc's §6): MRR against the goal, the
 * clients that still reach it on each plan — "the number that matters right
 * now" — and the book by plan. MRR is each paying client's monthly price, an
 * annual plan's ÷ 12; a free week counts nothing until it pays. Every figure
 * is admin_business_summary()'s, so this card and the overview agree.
 */
export const PlanGoal = async ({ summary, locale }: { summary: BusinessSummary; locale: Locale }) => {
  const t = await getTranslations("admin.goal")
  const money = (baisa: number) => formatMoney(baisa, locale)
  const count = (n: number) => formatNumber(n, locale)

  const tile = "flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3"

  return (
    <section aria-labelledby="admin-goal" className="flex flex-col gap-4">
      <div>
        <h2 id="admin-goal" className="heading text-base">
          {t("title", { goal: money(summary.goalBaisa) })}
        </h2>
        <p className="pt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`${tile} gap-2`}>
          <span className="label-caps text-muted-foreground">{t("mrr")}</span>
          <span className="numeric text-lg font-medium tabular-nums text-foreground">{money(summary.mrrBaisa)}</span>
          <span className="numeric text-xs text-muted-foreground">
            {t("ofGoal", { percent: formatPercent(summary.goalPct, locale, 1), goal: money(summary.goalBaisa) })}
          </span>
          <Meter value={Math.min(summary.mrrBaisa, summary.goalBaisa)} total={summary.goalBaisa} tone="brand" />
        </div>

        <div className={tile}>
          <span className="label-caps text-muted-foreground">{t("neededTitle")}</span>
          {summary.mrrBaisa >= summary.goalBaisa ? (
            <span className="pt-1 text-sm text-cleared">{t("reached")}</span>
          ) : (
            <dl className="grid grid-cols-3 gap-2 pt-1">
              {(["sales", "rental", "mixed"] as const).map((key) => (
                <div key={key} className="flex flex-col">
                  <dt className="text-xs text-muted-foreground">{t(`needed_${key}`)}</dt>
                  <dd className="numeric text-lg font-medium tabular-nums text-foreground">
                    {key === "mixed" ? t("about", { n: count(summary.needed.mixed) }) : count(summary.needed[key])}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {(["sales", "rental"] as const).map((plan) => (
          <div key={plan} className={tile}>
            <span className="label-caps text-muted-foreground">{t(`plan_${plan}`)}</span>
            <span className="numeric text-lg font-medium tabular-nums text-foreground">
              {t("clients", { count: summary.clients[plan], n: count(summary.clients[plan]) })}
            </span>
            <span className="numeric text-xs text-muted-foreground">
              {t("planMrr", { amount: money(summary.mrrByPlan[plan]) })}
            </span>
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { key: "arr", value: money(summary.arrBaisa) },
          { key: "newMonth", value: count(summary.newMonth) },
          { key: "churnedMonth", value: count(summary.churnedMonth) },
          {
            key: "netMonth",
            // an LTR isolate keeps the sign in front inside an Arabic page
            value: summary.netMonth > 0 ? `\u2066+${count(summary.netMonth)}\u2069` : count(summary.netMonth),
          },
        ].map((figure) => (
          <div key={figure.key} className={tile}>
            <dt className="label-caps text-muted-foreground">{t(figure.key)}</dt>
            <dd className="numeric text-base font-medium tabular-nums text-foreground">{figure.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
