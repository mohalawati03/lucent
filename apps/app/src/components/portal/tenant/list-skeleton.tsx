import * as React from "react"
import { useTranslations } from "next-intl"

import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

/**
 * A TENANT LIST MID-LOAD, in the shape of the table that is arriving.
 *
 * shared/table-skeleton.tsx already draws a real table's silhouette, and this
 * would be a call to it but for one thing: every portal table hides low-priority
 * COLUMNS below a breakpoint (founder note 6 — the columns give way so the table
 * never pans), and that shared component has no way to carry a per-column
 * responsive class into its cells. A skeleton showing five columns where the
 * phone is about to show two is the layout shift a skeleton exists to prevent.
 * So this is the same object with one field added: `className`, applied to the
 * heading cell AND the body cells, so the placeholder hides exactly where the
 * real column does.
 *
 * Everything else is the shared component's own reasoning, kept:
 *
 * - the HEADINGS are real. They are not loading, they are known, and naming the
 *   columns while the rows come is the difference between "something is
 *   happening" and "something is happening to my rent";
 * - the bar is `calc(1em * var(--leading-ui))` tall — one line of text in the
 *   cell it stands in, so the row is the right height in Arabic (1.85) and in
 *   Latin (1.5) without a hard-coded pixel;
 * - the rows are staggered with negative delays so they breathe out of step
 *   rather than blinking as one block, and the global reduced-motion switch
 *   freezes the pulse entirely;
 * - the table is aria-hidden and one live region beside it says the rows are
 *   coming, so a reader who cannot see the pulse is still told.
 */

/** One line of body text in the current script, so the row height matches. */
const BAR = "h-[calc(1em*var(--leading-ui))]"

/** Start each row mid-cycle so neighbours never pulse in lockstep. */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export type PortalSkeletonColumn = {
  /** The real heading, already translated. Omitted for an actions column. */
  label?: string
  /** The name of a column whose heading is a control rather than a word. */
  ariaLabel?: string
  /** Money: the heading and the placeholder both sit at the inline end. */
  money?: boolean
  /** The responsive class the real column carries, so the two hide together. */
  className?: string
  /** How much of the cell the placeholder fills. */
  bar?: string
}

export const PortalTableSkeleton = ({
  label,
  minWidth,
  columns,
  rows = 6,
}: {
  label: string
  /** Must match the real table's, or the columns re-set when the rows land. */
  minWidth?: string
  columns: PortalSkeletonColumn[]
  rows?: number
}) => {
  const t = useTranslations("ui.table")

  return (
    <>
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <Table
        aria-hidden
        label={label}
        minWidth={minWidth}
        surface="plane"
        stickyHeader={false}
      >
        <TableHeader>
          <TableRow interactive={false}>
            {columns.map((column, cell) => (
              <TableHead
                key={cell}
                money={column.money}
                className={column.className}
                aria-label={column.ariaLabel}
              >
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, row) => (
            <TableRow key={row} interactive={false}>
              {columns.map((column, cell) => (
                <TableCell key={cell} className={column.className}>
                  <Skeleton
                    style={stagger(row)}
                    className={cn(
                      BAR,
                      column.bar ?? "w-3/4",
                      column.money ? "ms-auto" : "me-auto"
                    )}
                  />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}
