import * as React from "react"
import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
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
 * A table mid-load, in the shape of the table that is arriving.
 *
 * route-skeletons.tsx already had a table placeholder, built out of flex divs
 * because there was no Table primitive to build it out of. This one is the real
 * thing: the real <table>, the real colgroup, the real Dune band, the real cell
 * padding, so the rows do not move when the data lands. That is the whole
 * purpose of a skeleton, and a placeholder whose rows are a different height
 * than the rows it stands in for is a placeholder that causes the layout shift
 * it was added to prevent.
 *
 * Two details do that work:
 *
 * - the placeholder bar is `calc(1em * var(--leading-ui))` tall — exactly one
 *   line of text in the cell it sits in. Arabic sets --leading-ui to 1.85 and
 *   Latin to 1.5, so the skeleton row is the right height in BOTH scripts
 *   without a single hard-coded pixel;
 * - the header is not a skeleton at all where the caller can pass `heads`. The
 *   column names are static — they are not loading — and showing them tells the
 *   reader what is coming while it comes. Progressive disclosure, not a grey
 *   rectangle.
 *
 * The pulse is the app's one motion at rest, and it is a loading state, so the
 * message IS the movement (§5). The global reduced-motion switch freezes it.
 */

/** One line of body text in the current script, so the row height matches. */
const barHeight = "h-[calc(1em*var(--leading-ui))]"

/** Start each row mid-cycle so neighbours never pulse in lockstep — the same
 *  rhythm route-skeletons.tsx uses for its own rows. */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export type SkeletonColumn = {
  /** The colgroup width — pass the same value the real table passes. */
  width?: string
  /** How much of the cell the placeholder fills. Defaults to most of it. */
  bar?: string
  align?: "start" | "end" | "center"
}

const barAlign = {
  start: "me-auto",
  end: "ms-auto",
  center: "mx-auto",
} as const

/**
 * The rows alone, for a table that is already on screen and is re-fetching —
 * drop this in place of <TableBody> and the head, the widths and the borders
 * stay exactly where the reader left them.
 */
export const TableSkeletonRows = ({
  columns,
  rows = 8,
  className,
}: {
  columns: SkeletonColumn[]
  rows?: number
  className?: string
}) => (
  <TableBody aria-hidden className={className}>
    {Array.from({ length: rows }, (_, row) => (
      <TableRow key={row} interactive={false}>
        {columns.map((column, cell) => (
          <TableCell key={cell} align={column.align}>
            <Skeleton
              style={stagger(row)}
              className={cn(
                barHeight,
                column.bar ?? "w-3/4",
                barAlign[column.align ?? "start"]
              )}
            />
          </TableCell>
        ))}
      </TableRow>
    ))}
  </TableBody>
)

/**
 * The whole table mid-load: the band, the widths, and `rows` placeholder rows.
 *
 * aria-hidden on the table follows the precedent route-skeletons set — the
 * arriving page announces itself, and a screen reader has nothing to gain from
 * eight rows of "loading". The one thing it does gain is the live region beside
 * it, so a reader who cannot see the pulse is still told the list is coming.
 */
export const TableSkeleton = ({
  columns,
  rows = 8,
  heads,
  band = "dune",
  label,
  minWidth,
  surface = "panel",
  className,
}: {
  columns: SkeletonColumn[]
  rows?: number
  /** The real <TableHead> cells, when the caller knows them (it usually does). */
  heads?: React.ReactNode
  band?: "dune" | "muted"
  /** Must match the real table's, or the plane arrives and the box leaves. */
  surface?: "panel" | "plane"
  label?: string
  minWidth?: string
  className?: string
}) => {
  const t = useTranslations("ui.table")

  return (
    <div className={className}>
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <Table
        aria-hidden
        surface={surface}
        label={label}
        minWidth={minWidth}
        stickyHeader={false}
        columns={columns.map((column) => ({ width: column.width }))}
      >
        <TableHeader band={band}>
          <TableRow interactive={false}>
            {heads ??
              columns.map((column, cell) => (
                <TableHead key={cell} align={column.align}>
                  <Skeleton
                    className={cn(
                      "h-3 opacity-70",
                      column.bar ?? "w-3/4",
                      barAlign[column.align ?? "start"]
                    )}
                  />
                </TableHead>
              ))}
          </TableRow>
        </TableHeader>
        <TableSkeletonRows columns={columns} rows={rows} />
      </Table>
    </div>
  )
}

/**
 * A whole list route mid-load: the page header's rhythm from route-skeletons,
 * then this table. The replacement for the flex-div `TablePageSkeleton` in a
 * loading.tsx — same container, real table shape.
 */
export const TableSkeletonPage = ({
  columns,
  rows = 8,
  heads,
  label,
  minWidth,
  withAction = true,
  className,
}: {
  columns: SkeletonColumn[]
  rows?: number
  heads?: React.ReactNode
  label?: string
  minWidth?: string
  withAction?: boolean
  className?: string
}) => (
  <div className={cn("mx-auto w-full max-w-6xl", className)}>
    <PageHeaderSkeleton withAction={withAction} />
    <TableSkeleton
      columns={columns}
      rows={rows}
      heads={heads}
      label={label}
      minWidth={minWidth}
    />
  </div>
)
