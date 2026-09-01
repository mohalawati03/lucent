import { getTranslations } from "next-intl/server"

import { OwnerStat } from "@/components/portal/owner/stat"
import type { Locale } from "@/i18n/config"
import { formatMoney } from "@/lib/format"

import type { OwnerBuildingSummary } from "./building-data"

/**
 * The single-building money tiles (§9): income this month, outstanding rent, and
 * expenses this month — every figure the owner's share, read straight from the
 * share-adjusted views. Read-only: the portal never edits (§9). Tabular figures
 * and Western digits (§12) come from formatMoney.
 *
 * They are the WORKSPACE's stat cells now (OwnerStat), the same object the
 * office's record pages set their figures in, rather than the portal's old
 * pastel chips — see components/portal/owner/stat.tsx. Only the outstanding
 * figure can take a colour, and only when there is genuinely something to chase:
 * money that arrived and money that was spent are not problems (§6).
 *
 * Three across on a laptop, two on a phone with the third dropping under them —
 * the record page's own stat grid, which never lets a money string share a
 * 120px column with itself.
 */
export const BuildingSummary = async ({
  summary,
  locale,
}: {
  summary: OwnerBuildingSummary
  locale: Locale
}) => {
  const t = await getTranslations("portal.owner.building")

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <OwnerStat
        label={t("summary.incomeThisMonth")}
        value={formatMoney(summary.collectedThisMonthBaisa, locale)}
      />
      <OwnerStat
        label={t("summary.outstanding")}
        value={formatMoney(summary.outstandingBaisa, locale)}
        tone={summary.outstandingBaisa > 0 ? "overdue" : undefined}
      />
      <OwnerStat
        label={t("summary.expensesThisMonth")}
        value={formatMoney(summary.expensesThisMonthBaisa, locale)}
        className="max-lg:col-span-2"
      />
    </div>
  )
}
