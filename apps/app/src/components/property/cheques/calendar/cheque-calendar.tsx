import Link from "next/link"
import { getTranslations } from "next-intl/server"
import {
  AlertTriangleIcon,
  CalendarClockIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockAlertIcon,
} from "lucide-react"

import type { Locale } from "@/i18n/config"
import { TableScroller } from "@/components/shared/table-scroller"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { formatBaisa } from "@/lib/format"

import { OPEN_STATUSES, chequeSignal, isoDay, type ChequeSignal } from "../status"

export type CalendarCheque = {
  id: string
  due_date: string
  amount_baisa: number
  status: string
}

type DayCell = {
  date: string
  day: number
  count: number
  total: number
  top: ChequeSignal
  breakdown: Map<string, number>
}

/** Urgency order, so a day is marked by its most-pressing cheque. */
const RANK: Record<ChequeSignal, number> = {
  bounced: 6,
  overdue: 5,
  dueTomorrow: 4,
  dueSoon: 3,
  open: 2,
  cleared: 1,
  quiet: 0,
}

/** Only problems get colour (§8.4.1). pending is a neutral token, so a plain
 *  upcoming day stays quiet; bounced and overdue carry real hue AND an icon. */
const MARK: Partial<
  Record<ChequeSignal, { border: string; text: string; Icon: typeof ClockAlertIcon }>
> = {
  bounced: { border: "border-s-bounced", text: "text-bounced", Icon: AlertTriangleIcon },
  overdue: { border: "border-s-overdue", text: "text-overdue", Icon: ClockAlertIcon },
  dueTomorrow: {
    border: "border-s-overdue",
    text: "text-overdue",
    Icon: CalendarClockIcon,
  },
  dueSoon: { border: "border-s-pending", text: "text-pending", Icon: CalendarClockIcon },
}

const localeTag = (locale: Locale) =>
  locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB"

/**
 * The month controls, in the register's own pill: porcelain on the warm page,
 * no edge, the canvas doing the separating — the same object the alerts band
 * above the list is made of, so a reader moving between the two views meets one
 * control shape.
 *
 * Two spellings here are deliberate, not stylistic. `border-0` is explicit
 * because the `outline` variant supplies a border and tailwind-merge only drops
 * a border WIDTH against another border width, never against a colour. And the
 * radius is an arbitrary value rather than the `rounded-pill` token name, because
 * tailwind-merge cannot see that a Tailwind-v4 CSS-first utility named for a
 * token belongs to the same group as the `rounded-md` the button already carries
 * — both would survive the merge and stylesheet order would decide which one
 * paints. Verified against twMerge rather than assumed.
 */
/* Hover is the house brand wash, not the icy `--accent` blue the founder
   caught on this page (control dress: hovers stay in the wool/ink family —
   the same `hover:bg-brand-wash/60` Button's outline variant paints). */
const PILL =
  "rounded-[var(--radius-pill)] border-0 bg-card hover:bg-brand-wash/60"

/**
 * The cheque calendar (§8.2): a month grid placing each cheque on its due date,
 * with the day's total and a mark for its most-urgent status, so an office sees
 * "what is coming in when". Calm and dense (§12): a plain upcoming day is quiet,
 * only bounced and overdue days take colour and an icon (§8.4.1). Each day's
 * meaning is also spelled out in its aria-label, so the marks never rely on hue.
 *
 * ── the retrofit ─────────────────────────────────────────────────────────────
 * The AGGREGATION, the ranking, the collectible-only day total, the drill-in and
 * the month arithmetic are untouched — this is a restyle, not a replacement. What
 * changed is that the grid wears the same clothes as the register beside it:
 *
 *   · the weekday row is plain muted type over the plane, parted by a hairline —
 *     exactly what `<TableHeader>` paints now that the tinted band is gone, so a
 *     reader moving between the list and the calendar meets ONE header treatment;
 *   · the grid sits on the register's own PLANE: the card surface at the card
 *     radius with no edge, so the calendar and the table are the same object seen
 *     two ways rather than two boxes with different corners;
 *   · every rule inside the grid is a HAIRLINE. Thirty-five cells outlined in
 *     `--border` (1.49:1) is 70 visible lines on one screen — the densest thing
 *     in the product, and drawn heavier than anything on the dashboard. At 1.33:1
 *     the month still reads as a grid and stops reading as a spreadsheet;
 *   · the trailing edge of each week and the closing edge of the last row are
 *     dropped, because the plane's own curve is the boundary there and a rule
 *     that runs into a 27px corner reads as a mistake;
 *   · the month controls are the page's porcelain pills, the same shape the
 *     alerts band above the register uses;
 *   · the legend keeps its icons AND its words.
 *
 * RTL is free: the grid is CSS `grid-template-columns` in the page's `dir`, so
 * the week runs right-to-left in Arabic with no per-direction override, the
 * urgency mark is `border-s` (inline-start), and the weekday labels and month
 * title come from `Intl` in the reader's locale.
 */
export const ChequeCalendar = async ({
  year,
  month,
  cheques,
  locale,
  prevHref,
  nextHref,
  todayHref,
  dayHref,
}: {
  year: number
  month: number
  cheques: CalendarCheque[]
  locale: Locale
  prevHref: string
  nextHref: string
  todayHref: string
  dayHref: (date: string) => string
}) => {
  const t = await getTranslations("property.cheques")

  const dtf = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(localeTag(locale), opts)

  const monthLabel = dtf({ month: "long", year: "numeric" }).format(
    new Date(year, month, 1)
  )

  // Weekday headers, Sunday-first (Omani week). 2023-01-01 was a Sunday.
  const weekdayFmt = dtf({ weekday: "short" })
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    weekdayFmt.format(new Date(2023, 0, 1 + i))
  )

  // Aggregate cheques onto their day.
  const byDay = new Map<string, DayCell>()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  for (let day = 1; day <= daysInMonth; day++) {
    const date = isoDay(new Date(year, month, day))
    byDay.set(date, { date, day, count: 0, total: 0, top: "quiet", breakdown: new Map() })
  }
  // The day TOTAL is the money still expected to come in: only OPEN/collectible
  // cheques (pending, deposited) count toward it. A bounced, replaced, returned
  // or cancelled cheque is dead money, so a bounced cheque and its same-month
  // replacement are not both summed (which doubled the day's headline figure).
  // count and the urgency mark still cover EVERY cheque on the day, so a bounced
  // one is still visible and still colours the cell (§8.4.1).
  const isCollectible = (status: string) =>
    (OPEN_STATUSES as readonly string[]).includes(status)
  for (const c of cheques) {
    const cell = byDay.get(c.due_date)
    if (!cell) continue
    cell.count += 1
    if (isCollectible(c.status)) cell.total += c.amount_baisa
    cell.breakdown.set(c.status, (cell.breakdown.get(c.status) ?? 0) + 1)
    const signal = chequeSignal(c.status, c.due_date)
    if (RANK[signal] > RANK[cell.top]) cell.top = signal
  }

  const startOffset = new Date(year, month, 1).getDay()
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7
  const today = isoDay(new Date())

  const cells: (DayCell | null)[] = []
  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - startOffset + 1
    if (dayNum < 1 || dayNum > daysInMonth) cells.push(null)
    else cells.push(byDay.get(isoDay(new Date(year, month, dayNum)))!)
  }

  const ariaFor = (cell: DayCell): string => {
    if (cell.count === 0) return String(cell.day)
    const parts = [...cell.breakdown.entries()].map(
      ([status, n]) => `${n} ${t(`status.${status}`)}`
    )
    return `${cell.day}: ${parts.join(", ")}`
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="heading numeric text-base">{monthLabel}</h2>
        {/* no-print: month navigation is a screen control; on paper the month
            that was printed is the document. */}
        <div className="no-print flex items-center gap-1.5">
          <Button asChild variant="outline" className={PILL}>
            <Link href={todayHref}>{t("calendar.today")}</Link>
          </Button>
          {/* Chevrons point by reading direction: the icons sit in a dir-aware
              row, and prev/next are semantic hrefs, so RTL needs no swap beyond
              mirroring the glyph. */}
          <Button asChild variant="outline" size="icon" className={PILL}>
            <Link href={prevHref} aria-label={t("calendar.prev")}>
              <ChevronLeftIcon aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
          <Button asChild variant="outline" size="icon" className={PILL}>
            <Link href={nextHref} aria-label={t("calendar.next")}>
              <ChevronRightIcon aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
      </div>

      {/* A 7-column month cannot compress to 390px, so the month block keeps a
          working width and pans inside the shared scroller (edge fade, momentum,
          RTL mirror) — the same scroller every table in the app lives in, and on
          the same Cloud plane, so the grid reads as content rather than as page.
          Header and legend stay outside it. */}
      <TableScroller label={monthLabel} surface="plane" className="bg-card max-lg:overflow-x-auto">
        <div className="min-w-[40rem]">
          {/* The header treatment <TableHeader> paints — quiet type over the
              plane, closed by a hairline — so the calendar and the register
              agree without either drawing a band. */}
          <div className="grid grid-cols-7 border-b border-hairline">
            {weekdays.map((label) => (
              <div
                key={label}
                className="label-caps px-2 py-2.5 text-center text-muted-foreground"
              >
                {label}
              </div>
            ))}
          </div>
          {/* The trailing rule of every week and the closing rule of the last
              row are dropped here rather than per cell: the plane's curve is the
              boundary at those two edges, and a hairline running into a 27px
              corner reads as a mistake. */}
          <div className="grid grid-cols-7 [&>*:nth-child(7n)]:border-e-0 [&>*:nth-last-child(-n+7)]:border-b-0">
            {cells.map((cell, i) => {
              if (!cell) {
                return (
                  <div
                    key={i}
                    aria-hidden
                    className="min-h-20 border-b border-e border-hairline bg-muted/40"
                  />
                )
              }
              const isToday = cell.date === today
              const mark = cell.count > 0 ? MARK[cell.top] : undefined
              const inner = (
                <>
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "numeric text-xs",
                        isToday
                          ? "flex size-5 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {cell.day}
                    </span>
                    {mark && (
                      <mark.Icon className={cn("size-3.5", mark.text)} aria-hidden />
                    )}
                  </div>
                  {cell.count > 0 && (
                    <div className="mt-auto flex flex-col gap-0.5">
                      <span className="numeric text-sm font-medium">
                        {formatBaisa(cell.total, locale)}
                      </span>
                      <span className="numeric text-2xs text-muted-foreground">
                        {t("calendar.chequeCount", { count: cell.count })}
                      </span>
                    </div>
                  )}
                </>
              )
              const cls = cn(
                "flex min-h-20 flex-col border-b border-e border-hairline p-2 text-start",
                mark && `border-s-2 ${mark.border}`,
                /* A day with cheques behaves like a table row under the
                   cursor — and hovers in the brand wash, never the icy
                   `--accent` blue (founder note f: wool/ink family only). */
                cell.count > 0 && "hover:bg-brand-wash/40"
              )
              return cell.count > 0 ? (
                <Link
                  key={i}
                  href={dayHref(cell.date)}
                  /* prefetch off (note 55): a busy month draws thirty of
                     these, all onto /cheques with only the query differing —
                     thirty viewport prefetches of one shell is spam, and the
                     register's shell is already warm from the view switch. */
                  prefetch={false}
                  aria-label={ariaFor(cell)}
                  className={cls}
                >
                  {inner}
                </Link>
              ) : (
                <div key={i} className={cls}>
                  {inner}
                </div>
              )
            })}
          </div>
        </div>
      </TableScroller>

      {/* Legend: the marks in words, so the grid reads without relying on hue. */}
      <div>
        <hr className="ledger-rule" />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangleIcon className="size-3.5 text-bounced" aria-hidden />
            {t("calendar.legendBounced")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ClockAlertIcon className="size-3.5 text-overdue" aria-hidden />
            {t("calendar.legendOverdue")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarClockIcon className="size-3.5 text-pending" aria-hidden />
            {t("calendar.legendDueSoon")}
          </span>
        </div>
      </div>
    </div>
  )
}
