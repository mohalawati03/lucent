import { BanknoteIcon, Building2Icon, ReceiptTextIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import type { Locale } from "@/i18n/config"
import { getDashboardMetricsCached } from "@/lib/dashboard"
import { formatMoney, formatPercent } from "@/lib/format"

import { StatCard, type KpiDirection } from "./stat-card"

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`

/** First and last day of the current calendar month, local, YYYY-MM-DD. */
const monthWindow = (): { from: string; to: string } => {
  const now = new Date()
  return {
    from: iso(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  }
}

/**
 * A percent delta of current against a prior figure, or null when there is no
 * basis. §8.1 "Every KPI carries a comparison", but a comparison with no prior
 * value is invented, not carried, so a null prior (the precompute has not kept
 * ~30 days of history yet) or a zero base returns null and the card shows no
 * pill rather than a fabricated one.
 */
const compare = (
  current: number | string,
  prev: number | string | null
): { direction: KpiDirection; deltaPercent: number } | null => {
  if (prev === null) return null
  const c = Number(current)
  const p = Number(prev)
  if (!Number.isFinite(p) || p <= 0) return null
  const deltaPercent = ((c - p) / p) * 100
  const direction: KpiDirection =
    deltaPercent > 0.5 ? "up" : deltaPercent < -0.5 ? "down" : "flat"
  return { direction, deltaPercent }
}

/**
 * THE STAT ROW (§8.1 Band 1), in the reference dashboard's own three figures.
 * Manager and owner only — the shell mounts it for those roles alone (§2:
 * staff see no financial totals), and the precompute it reads returns a staff
 * session no row at RLS besides.
 *
 * WHY THESE THREE. The reference's row is Total Property / Number of Sales /
 * Total Sales, and the founder wants that STRUCTURE, so the cards are its
 * honest rentals equivalents from figures the precompute already holds:
 *
 *   Total properties     totalUnits — a rentals office's inventory IS its
 *                        units. The caption carries the occupancy split, which
 *                        is what the old occupancy card said in reverse.
 *   Payments this month  what falls due this month — the current month's
 *                        expected figure from collectionsSeries, the closest
 *                        honest thing to a "number of sales" this product has
 *                        (no per-payment count exists in the precompute, and a
 *                        count is not invented for a card). Compared against
 *                        last month's expected, full month to full month.
 *   Collected this month unchanged from the previous strip: month-to-date
 *                        against last month TO THE SAME DAY (0016).
 *
 * The outstanding figure the old strip carried is not lost, it is simply no
 * longer a dashboard card: the reports hub's headline row still leads with it,
 * and /contracts still filters to it. Due-this-week stays de-duplicated into
 * the greeting band, as before.
 *
 * A null metrics read (a manager whose org the refresh job has not populated
 * yet, or a transport blip) renders nothing rather than a wrong zero.
 */
export const KpiStrip = async ({ locale }: { locale: Locale }) => {
  const t = await getTranslations("property.dashboard.kpi")
  // Shared with the greeting band through React's request-scoped cache, so the
  // precompute is still read exactly once per dashboard load (§13).
  const m = await getDashboardMetricsCached()
  if (!m) return null

  const month = monthWindow()
  const pct = (value: number): string => formatPercent(Math.abs(value), locale)
  const money = (value: number | string) => formatMoney(value, locale)

  /** The pill plus the sentence a screen reader hears in place of the arrow. */
  const pill = (
    d: { direction: KpiDirection } | null,
    label: string
  ): { direction: KpiDirection; label: string; srLabel: string } | undefined =>
    d
      ? {
          direction: d.direction,
          label,
          srLabel:
            d.direction === "flat"
              ? t("delta.flat")
              : t(d.direction === "up" ? "delta.up" : "delta.down", { value: label }),
        }
      : undefined

  // ── Total properties ──────────────────────────────────────────────────────
  const deltaUnits =
    m.occupiedUnitsPrev === null ? null : m.occupiedUnits - m.occupiedUnitsPrev

  // ── Payments this month ───────────────────────────────────────────────────
  // The series is ordered oldest-first by the precompute (migration 0016), so
  // the last entry IS the current month and the one before it is last month.
  const thisMonth = m.collectionsSeries.at(-1)
  const lastMonth = m.collectionsSeries.at(-2)
  const expectedThisMonth = thisMonth ? Number(thisMonth.expected_baisa) : 0
  const expectedLastMonth = lastMonth ? Number(lastMonth.expected_baisa) : null
  // Expected is a whole-month figure on both sides, so unlike the collected
  // card this comparison needs no to-date trim to be fair.
  const expected = compare(expectedThisMonth, expectedLastMonth)

  // The payments card's caption: how much of what falls due has already come
  // in — this month's collected against this month's expected, both from the
  // same series entry.
  const collectedOfExpected = thisMonth ? Number(thisMonth.collected_baisa) : 0
  const collectedPercent =
    expectedThisMonth > 0
      ? Math.min(100, Math.round((collectedOfExpected / expectedThisMonth) * 100))
      : null

  // ── Collected this month ──────────────────────────────────────────────────
  // Like-for-like: month-to-date against last month to the SAME day (0016), not
  // against a full prior month (which understates every early-month comparison).
  const collected = compare(m.collectedThisMonthBaisa, m.collectedLastMonthToDateBaisa)

  return (
    <section aria-labelledby="kpi-heading" data-tour="kpis">
      <h2 id="kpi-heading" className="sr-only">
        {t("heading")}
      </h2>
      {/* Between sm and xl the third card spans the row instead of standing
          alone beside an empty slot. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 sm:[&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1">
        <StatCard
          label={t("totalProperties")}
          /* A count, not money: Western digits in both locales, the convention
             lib/format.ts pins for every figure in the product. */
          value={String(m.totalUnits)}
          href="/units"
          Icon={Building2Icon}
          tone="tosca"
          caption={t("ofUnits", {
            occupied: String(m.occupiedUnits),
            total: String(m.totalUnits),
          })}
          delta={
            deltaUnits !== null && deltaUnits !== 0
              ? pill(
                  { direction: deltaUnits > 0 ? "up" : "down" },
                  t("unitsDelta", {
                    count: Math.abs(deltaUnits),
                    n: String(Math.abs(deltaUnits)),
                  })
                )
              : undefined
          }
        />

        <StatCard
          label={t("payments")}
          value={money(expectedThisMonth)}
          href={`/payments?from=${month.from}&to=${month.to}`}
          Icon={ReceiptTextIcon}
          tone="purple"
          caption={
            collectedPercent !== null
              ? t("collectedOfExpected", {
                  percent: formatPercent(collectedPercent, locale),
                })
              : ""
          }
          delta={pill(expected, expected ? pct(expected.deltaPercent) : "")}
        />

        <StatCard
          label={t("collected")}
          value={money(m.collectedThisMonthBaisa)}
          href={`/payments?from=${month.from}&to=${month.to}`}
          Icon={BanknoteIcon}
          tone="green"
          /* The pill compares month-to-date against LAST MONTH TO THE SAME DAY
             (migration 0016), so the caption names that same figure. Captioning
             it with last month's full total instead would put a percentage
             beside a number it was not computed from, and every reader who
             checked the arithmetic would find it wrong. */
          caption={t("lastMonthToDate", {
            value: money(m.collectedLastMonthToDateBaisa),
          })}
          delta={pill(collected, collected ? pct(collected.deltaPercent) : "")}
        />
      </div>
    </section>
  )
}
