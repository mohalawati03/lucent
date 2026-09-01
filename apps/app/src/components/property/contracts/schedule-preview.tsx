"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react"

import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney } from "@/lib/format"
import type { GeneratedSchedule } from "@/lib/contracts/generate"
import { TableScroller } from "@/components/shared/table-scroller"

/**
 * The "this creates 12 rent charges and 4 cheques, first due 1 Sep" moment
 * (§8.3) rendered before commit. The generator's generateSchedule is a pure
 * function, so the panel recomputes live as the office fills the form; the server
 * regenerates the identical rows on commit and never trusts these figures for
 * storage (§14). The detail table collapses so the summary sentence stays the
 * headline.
 */
export const SchedulePreviewPanel = ({
  schedule,
  locale,
  /** Set for a short stay (#9): the derived checkout, so the summary reads
   *  "one upfront charge ... checkout on ..." instead of a period count. */
  shortTerm,
}: {
  schedule: GeneratedSchedule | null
  locale: Locale
  shortTerm?: { endDate: string; endTime: string | null } | null
}) => {
  const t = useTranslations("property.contracts.preview")
  const [open, setOpen] = useState(false)

  if (!schedule || schedule.periodCount === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-sm text-muted-foreground">
        {t("empty")}
      </div>
    )
  }

  const firstDue = schedule.charges[0]?.dueDate ?? null
  const chequeCount = schedule.chequeCount
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-card px-4 py-4">
      <p className="text-sm">
        {shortTerm
          ? t("shortSummary", {
              amount: formatMoney(schedule.totalBaisa, locale),
              date: firstDue ? formatDate(firstDue, locale) : "",
              checkout: formatDate(shortTerm.endDate, locale),
            })
          : chequeCount > 0
            ? t("summaryWithCheques", {
                charges: schedule.periodCount,
                cheques: chequeCount,
                date: firstDue ? formatDate(firstDue, locale) : "",
              })
            : t("summary", {
                charges: schedule.periodCount,
                date: firstDue ? formatDate(firstDue, locale) : "",
              })}
      </p>
      <p className="numeric text-sm text-muted-foreground">
        {t("total")}:{" "}
        <span className="font-medium">{formatMoney(schedule.totalBaisa, locale)}</span>
      </p>

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex w-fit items-center gap-1 text-xs font-medium text-brand-ink hover:underline"
        aria-expanded={open}
      >
        <Chevron className="size-3.5 rtl:-scale-x-100" aria-hidden />
        {open ? t("hideDetail") : t("showDetail")}
      </button>

      {open && (
        /* Nested inside the preview card, so it takes no box of its own —
           plane surface (no border, note 8), padding zeroed because the card
           already provides the ground and gutter. */
        <TableScroller label={t("showDetail")} surface="plane" className="rounded-md p-0 max-lg:overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-3 py-2 text-start font-medium">{t("period")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("due")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("amount")}</th>
                {chequeCount > 0 && (
                  <th className="px-3 py-2 text-start font-medium">{t("cheque")}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {schedule.charges.map((charge) => {
                const cheque =
                  charge.chequeIndex != null ? schedule.cheques[charge.chequeIndex] : null
                return (
                  <tr key={charge.index} className="border-b border-border last:border-0">
                    <td className="numeric px-3 py-2">
                      {formatDate(charge.periodStart, locale)} –{" "}
                      {formatDate(charge.periodEnd, locale)}
                    </td>
                    <td className="numeric px-3 py-2">{formatDate(charge.dueDate, locale)}</td>
                    <td className="numeric px-3 py-2 text-end">
                      {formatMoney(charge.amountBaisa, locale)}
                    </td>
                    {chequeCount > 0 && (
                      <td className="numeric px-3 py-2 text-muted-foreground">
                        {cheque ? cheque.chequeNumber : "–"}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroller>
      )}
    </div>
  )
}
