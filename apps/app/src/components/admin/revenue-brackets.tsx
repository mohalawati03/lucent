import { getTranslations } from "next-intl/server"

import { Meter } from "@/components/property/dashboard/kpi/graphics"
import type { Locale } from "@/i18n/config"
import { BRACKETS } from "@/lib/billing/pricing"
import { displayName, formatMoney, formatNumber, formatPercent } from "@/lib/format"
import { cn } from "@/lib/utils"

import type { SubscriptionMeter } from "./data"

/** The founder's two MRR goals (the update, §7): 800 OMR, then 10,000 OMR. */
const GOALS_BAISA = [800_000, 10_000_000] as const

/** How near a bracket line a client must sit to be named as about to cross it. */
const NEAR_UNITS = 10

/**
 * MRR AGAINST THE GOALS, AND WHERE EVERY CLIENT SITS ON THE PRIVATE LADDER
 * (0064). Admin only, so the bracket rates are shown here and nowhere public.
 *
 * The distribution counts each client in the bracket of its LIVE active count —
 * the bracket the next 1st's count will price it at — and names every client
 * within ten units of a line, either side, because that is where a cluster of
 * accounts is about to cross: just under 101, a client is one unit from a
 * lower bill; just over, a few archived units from a higher one.
 */
export const RevenueBrackets = async ({
  meters,
  locale,
}: {
  meters: SubscriptionMeter[]
  locale: Locale
}) => {
  const t = await getTranslations("admin.brackets")
  const mrr = meters.reduce((sum, m) => sum + m.mrrBaisa, 0)

  const lower = (index: number) => (index === 0 ? 1 : BRACKETS[index - 1].upTo + 1)
  const bracketOf = (units: number) => Math.max(0, BRACKETS.findIndex((b) => units <= b.upTo))

  const tiles = BRACKETS.map((bracket, index) => {
    const inBracket = meters.filter((m) => bracketOf(m.liveActive) === index)
    return {
      key: index,
      label: Number.isFinite(bracket.upTo)
        ? t("range", { from: formatNumber(lower(index), locale), to: formatNumber(bracket.upTo, locale) })
        : t("rangeOpen", { from: formatNumber(lower(index), locale) }),
      rate: formatMoney(bracket.rateBaisa, locale),
      clients: inBracket.length,
      units: inBracket.reduce((sum, m) => sum + m.liveActive, 0),
    }
  })

  // Every line between two brackets: 100|101, 250|251, 500|501.
  const lines = BRACKETS.slice(0, -1).map((b) => b.upTo)
  const near = meters
    .map((m) => {
      const line = lines.find((l) => Math.abs(m.liveActive - (l + 0.5)) <= NEAR_UNITS)
      return line === undefined ? null : { meter: m, line, below: m.liveActive <= line }
    })
    .filter((x): x is { meter: SubscriptionMeter; line: number; below: boolean } => x !== null)
    .sort((a, z) => a.meter.liveActive - z.meter.liveActive)

  return (
    <section aria-labelledby="admin-brackets" className="flex flex-col gap-4">
      <div>
        <h2 id="admin-brackets" className="heading text-base">
          {t("title")}
        </h2>
        <p className="pt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {/* MRR against the two goals */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
          <span className="label-caps text-muted-foreground">{t("mrr")}</span>
          <span className="numeric text-lg font-medium tabular-nums text-foreground">{formatMoney(mrr, locale)}</span>
        </div>
        {GOALS_BAISA.map((goal) => (
          <div key={goal} className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3">
            <span className="label-caps text-muted-foreground">
              {t("goal", { amount: formatMoney(goal, locale) })}
            </span>
            <span className="numeric text-sm tabular-nums text-foreground">
              {t("ofGoal", { percent: formatPercent((mrr / goal) * 100, locale, 1) })}
            </span>
            <Meter value={Math.min(mrr, goal)} total={goal} tone="brand" />
          </div>
        ))}
      </div>

      {/* the ladder */}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <li key={tile.key} className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
            <span className="label-caps text-muted-foreground">{tile.label}</span>
            <span className="numeric text-xs text-muted-foreground">{t("rateEach", { rate: tile.rate })}</span>
            <span className="numeric pt-1 text-lg font-medium tabular-nums text-foreground">
              {t("clients", { count: tile.clients, n: formatNumber(tile.clients, locale) })}
            </span>
            <span className="numeric text-xs text-muted-foreground">
              {t("units", { n: formatNumber(tile.units, locale) })}
            </span>
          </li>
        ))}
      </ul>

      {near.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t("nearTitle")}</h3>
          <ul className="flex flex-col gap-1.5">
            {near.map(({ meter, line, below }) => (
              <li
                key={meter.orgId}
                className={cn(
                  "flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm"
                )}
              >
                <span className="font-medium text-foreground">
                  {displayName(meter.nameEn, meter.nameAr, locale)}
                </span>
                <span className="numeric text-muted-foreground">
                  {below
                    ? t("nearBelow", {
                        units: formatNumber(meter.liveActive, locale),
                        gap: formatNumber(line + 1 - meter.liveActive, locale),
                        line: formatNumber(line + 1, locale),
                      })
                    : t("nearAbove", {
                        units: formatNumber(meter.liveActive, locale),
                        gap: formatNumber(meter.liveActive - line, locale),
                        line: formatNumber(line, locale),
                      })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
