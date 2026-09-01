import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A FIGURE AND WHAT IT COUNTS, in the dashboard's pill.
 *
 * The payments and expenses registers each opened with a bordered strip reading
 * "Payments: 637   Total: OMR 455,118.000" — the same facts, in the same order,
 * in a shape the redesign has no other use for. The dashboard already draws this
 * exact object: the greeting band's "OMR 4,675.000 / Due this week, 7 items" is a
 * porcelain pill on the warm page, the figure over the thing it counts. So the
 * strip becomes one pill per figure, at that anatomy and those two type steps.
 *
 * NO NEW COPY. The labels are the page's existing `totals.*` strings, moved from
 * in front of the number to under it — which is also the reading order the
 * dashboard's stat card uses, and the reason the figures now line up across a row
 * instead of running together on one line.
 *
 * The pill takes no border and no shadow, like every other plane in this design:
 * the warm canvas underneath is what separates it from the page. Measured on the
 * live DOM at 1366×768 — ink #182633 on porcelain #faf8f3, 14.51:1 for the
 * figure; #6c665a on the same, 5.37:1 for the label.
 *
 * `tabular-nums` on the figure, always: two pills side by side whose digits do
 * not share a width read as two different type sizes.
 *
 * It lives here rather than in `components/shared` because it is a register's
 * summary, not a primitive — three call sites across the five collection pages
 * this role owns. If the other lists want it, this is the file to import from
 * rather than the pattern to re-type.
 */
export const ListStat = ({
  figure,
  label,
  className,
}: {
  figure: React.ReactNode
  label: string
  className?: string
}) => (
  <div
    className={cn(
      "flex min-w-0 flex-col justify-center gap-0.5 rounded-pill bg-card px-6 py-3",
      className
    )}
  >
    <span className="numeric truncate text-lg font-semibold text-foreground tabular-nums">
      {figure}
    </span>
    <span className="truncate text-2xs text-tertiary-foreground">{label}</span>
  </div>
)

/**
 * The row those pills sit in, at the dashboard's own 12px gutter, with the same
 * 12px below it that separates one band from the next there.
 *
 * A GRID of equal cells, not a shrink-wrapped flex row (note 63): two or three
 * content-width pills huddled at the inline start left the rest of the band
 * empty, and the founder read the huddle as an accident. Equal columns share
 * the full measure the table below already claims, so the band reads as one
 * quiet plane of figures — the dashboard's stat strip, not a queue. On a
 * phone the columns stack, which is the same grid with nothing to share.
 *
 * no-print: a totals pill is a screen affordance — on paper the register is the
 * document and the total belongs to its footer, which is where the print
 * stylesheet has always put it.
 */
export const ListStatRow = ({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) => (
  <div
    className={cn(
      "no-print mb-3 grid grid-cols-1 items-stretch gap-3 sm:grid-flow-col sm:auto-cols-fr",
      className
    )}
  >
    {children}
  </div>
)
