import { getTranslations } from "next-intl/server"

import { IncomeTrend } from "@/components/portal/owner/income-trend"
import type {
  TrendBar,
  TrendPoint,
  TrendScale,
} from "@/components/portal/owner/income-trend"
import { OwnerStat } from "@/components/portal/owner/stat"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import type { Locale } from "@/i18n/config"
import { formatMoney } from "@/lib/format"

/**
 * The combined top of the portfolio (§9): the landlord's income this month and
 * what is still outstanding, both summed across EVERY building they hold and
 * both already share-adjusted — every baisa here was read straight from
 * owner_portal_monthly, so no share arithmetic happens in this component. The
 * trend sits with them because a landlord opens this to answer "what was owed,
 * what came in, what is still out". The combined statement itself is a period
 * picker of its own (StatementLauncher) placed below on the portfolio page, so
 * an owner chooses a month, a range or year-to-date rather than only ever the
 * current month.
 *
 * ── dressed as the WORKSPACE, not as a portal of its own ────────────────────
 * The pastel chips this band used to wear were the old band shell's idea of a
 * figure. Inside the office's canvas the figures are the record page's stat
 * strip (OwnerStat) and the trend is a plain porcelain card with the 20px card
 * title the whole workspace heads its cards with — so a landlord and the office
 * manager who supports them are looking at the same object.
 *
 * Colour survives only where it MEANS something: outstanding money the office is
 * still chasing carries the overdue tone and its glyph. Income does not, because
 * money that arrived is not a thing to act on (§6).
 *
 * ── this component formats, the island draws (founder, this round) ──────────
 * The trend card grew a 6 ⇄ 12 month toggle, which is client state, so the card
 * itself is now an island. Everything it prints is composed HERE, on the server:
 * the month words through Intl, both figures through the app's own money
 * formatter (§7: never a hand-suffixed figure), and one ceiling per offered
 * range so a reader's bars are always scaled to the months in front of them.
 * The island receives finished strings and does nothing but slice and draw.
 */
export const PortfolioSummary = async ({
  incomeThisMonthBaisa,
  outstandingBaisa,
  trend,
  locale,
}: {
  incomeThisMonthBaisa: number
  outstandingBaisa: number
  trend: TrendPoint[]
  locale: Locale
}) => {
  const t = await getTranslations("portal.owner.portfolio")

  /* A month with rent DUE and nothing collected is exactly the case this card
     now exists to show, so the emptiness test asks about both series: only a
     landlord with no charges and no payments at all gets the note instead. */
  const hasIncome = trend.some((p) => p.expectedBaisa > 0 || p.collectedBaisa > 0)

  const localeTag = locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB"
  const monthShort = new Intl.DateTimeFormat(localeTag, { month: "short" })
  /* The axis keeps its short month; the hover card and the hidden table spell it
     out with the year, because a twelve-month window crosses a January and "Jan"
     alone cannot say which one. */
  const monthLong = new Intl.DateTimeFormat(localeTag, {
    month: "long",
    year: "numeric",
  })

  /* The current month is the last point in the series by construction (the page
     builds the window ending on it), and it is the one column whose collected
     figure is not final. */
  const currentKey = trend.at(-1)?.month ?? null
  const bars: TrendBar[] = trend.map((p) => {
    const date = new Date(p.month)
    return {
      key: p.month,
      short: monthShort.format(date),
      long: monthLong.format(date),
      expected: p.expectedBaisa,
      collected: p.collectedBaisa,
      expectedText: formatMoney(p.expectedBaisa, locale),
      collectedText: formatMoney(p.collectedBaisa, locale),
      current: p.month === currentKey,
    }
  })

  /* ONE CEILING PER OFFERED RANGE, computed over the months that range actually
     shows: a landlord who narrows to six months is asking to see those six, and
     a plot still scaled to a tall month twelve back would flatten every bar in
     front of them. The tallest of the two series sets it — never the sum — so
     the pair is read against one another and against nothing else. */
  const scaleFor = (months: 6 | 12): TrendScale => {
    const slice = bars.slice(Math.max(0, bars.length - months))
    return {
      months,
      ceiling: Math.max(0, ...slice.map((b) => Math.max(b.expected, b.collected))),
    }
  }
  const scales: TrendScale[] = bars.length > 6 ? [scaleFor(6), scaleFor(12)] : [scaleFor(12)]

  return (
    <>
      {/* Two figures, two equal cells, at the canvas's own 12px gutter — and
          they stay two columns on a phone rather than stacking, because two
          short money strings side by side is the one comparison this page
          exists to make. */}
      <div className="grid grid-cols-2 gap-3">
        <OwnerStat
          label={t("incomeThisMonth")}
          value={formatMoney(incomeThisMonthBaisa, locale)}
        />
        <OwnerStat
          label={t("outstanding")}
          value={formatMoney(outstandingBaisa, locale)}
          tone={outstandingBaisa > 0 ? "overdue" : undefined}
        />
      </div>

      <RecordCard as="section">
        {hasIncome ? (
          /* The header belongs to the card itself now: the range toggle lives at
             the title's inline-end and is client state, so one component owns
             that whole row — exactly as the office's collections chart does. */
          <IncomeTrend
            title={t("trendTitle")}
            description={t("shareAdjustedNote")}
            bars={bars}
            scales={scales}
            labels={{
              expected: t("expected"),
              collected: t("collected"),
              range6: t("range6"),
              range12: t("range12"),
              rangeLabel: t("rangeLabel"),
              inProgress: t("monthInProgress"),
              summary: t("trendSummary", { count: String(bars.length) }),
              tableCaption: t("trendTableCaption"),
              monthColumn: t("monthColumn"),
            }}
          />
        ) : (
          <>
            <RecordCardHeader
              title={t("trendTitle")}
              description={t("shareAdjustedNote")}
            />
            <p className="text-sm text-muted-foreground">{t("trendEmpty")}</p>
          </>
        )}
      </RecordCard>
    </>
  )
}
