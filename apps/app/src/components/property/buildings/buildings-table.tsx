"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  MoreHorizontalIcon,
  PencilIcon,
  SquareArrowOutUpRightIcon,
  TriangleAlertIcon,
} from "lucide-react"

import type { Locale } from "@/i18n/config"
import { formatPercent } from "@/lib/format"
import { CardGrid, CardField, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import {
  Table,
  TableActionsCell,
  TableActionsHead,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

export type BuildingSortField = "name" | "units" | "occupancy"

export type BuildingTableRow = {
  id: string
  name: string
  /** "Al Khuwair · Muscat", already localised and joined by the server. */
  location: string
  totalUnits: number
  /** Whole percent, or null for a building that holds no units yet. */
  occupancy: number | null
  /** The primary owner's name, or null when nobody is recorded. */
  ownerName: string | null
  /** Active owners beyond the primary one. */
  ownerExtra: number
}

/**
 * THE BUILDINGS TABLE — the portfolio list, rebuilt on the /units pattern: the
 * Table primitive, the Dune band closed by the ledger edge, hairline rows,
 * deliberate column widths under `table-fixed`, the two figures tabular and at
 * the inline end, and a row-actions menu that a keyboard reaches.
 *
 * ── the one figure allowed to carry colour ───────────────────────────────────
 * Only problems get colour, and on this page the one figure that can BE a
 * problem is occupancy. A building letting at 88% is not a problem; it is a
 * building. So the number is plain ink at every healthy level and only takes the
 * overdue tone once it falls below LOW_OCCUPANCY — and when it does it takes a
 * glyph and a spoken label with it, because a figure that means "act on this"
 * must never mean it in hue alone. On the demo portfolio (86-100%) not one row
 * carries colour, which is the point.
 *
 * A building with no units has no occupancy to state, so it prints an en dash
 * rather than a 0% that would read as the worst row in the list.
 *
 * ── what it deliberately does NOT do ─────────────────────────────────────────
 * No selection column and no bulk pill: this list has never carried a bulk
 * action, and a checkbox whose only outcome is a count is furniture. The row
 * menu holds the two things a building row can already do — open it and edit
 * it. Deleting a building stays on the record page, where the units it would
 * take with it are on screen.
 *
 * Sorting only rewrites the query string; the server re-reads and re-orders.
 * Nothing here queries anything.
 */

/** Below this share let, a building is a problem worth an office's attention. */
const LOW_OCCUPANCY = 80

export const BuildingsTable = ({
  rows,
  locale,
  sort,
  dir = "asc",
  canWrite = false,
  empty,
}: {
  rows: BuildingTableRow[]
  locale: Locale
  /** The server's current order. Omit for a table that does not sort. */
  sort?: BuildingSortField
  dir?: "asc" | "desc"
  /** Staff on a writable org reach Edit from the row menu. */
  canWrite?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.buildings")
  const router = useRouter()
  // Nothing rides with this list's result set: it is a bounded read with no
  // keyset cursor, so a sort change has nothing to drop.
  const { setParams } = useSetParam([])

  const sortable = sort !== undefined

  /** The active column flips; a new column starts at the page's own default
   *  direction rather than inheriting the previous column's, and both defaults
   *  stay OUT of the URL so the common view has a clean one. */
  const applySort = (field: BuildingSortField) => {
    const active = sort === field
    const next = active ? (dir === "asc" ? "desc" : "asc") : "asc"
    setParams({
      sort: field === "name" ? "" : field,
      dir: next === "asc" ? "" : next,
    })
  }

  const sortState = (field: BuildingSortField) =>
    sortable ? (sort === field ? dir : false) : undefined

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells — under `table-fixed` the first row is what sizes the
   * columns, so a width and the `max-*:hidden` that retires its column travel
   * together. The building's own name takes the remainder, because how long a
   * building is called belongs to the office rather than to the product. When
   * the card narrows, the columns STEP OUT instead of the table panning: the
   * location first (the filters state it in full), then the owners (a list,
   * whole on the record). The name and the two figures never leave.
   */
  const colCount = 5 + (canWrite ? 1 : 0)

  return (
    <Table
      /* The founder's card, not the old bordered box: 27px, borderless,
         padded, so the rows sit inside a plane on the warm canvas exactly
         as the dashboard's list rows do. */
      surface="plane"
      label={t("title")}
      className="table-fixed"
    >
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead
            sortDirection={sortState("name")}
            onSort={sortable ? () => applySort("name") : undefined}
          >
            {t("columns.name")}
          </TableHead>
          <TableHead className="md:w-40 lg:w-52 max-md:hidden">{t("columns.location")}</TableHead>
          <TableHead
            numeric
            align="end"
            className="md:w-[5.5rem]"
            sortDirection={sortState("units")}
            onSort={sortable ? () => applySort("units") : undefined}
          >
            {t("columns.units")}
          </TableHead>
          <TableHead
            numeric
            align="end"
            className="md:w-[7.5rem]"
            sortDirection={sortState("occupancy")}
            onSort={sortable ? () => applySort("occupancy") : undefined}
          >
            {t("columns.occupancy")}
          </TableHead>
          <TableHead className="md:w-56 max-xl:hidden">{t("columns.owners")}</TableHead>
          {canWrite && <TableActionsHead label={t("rowActions")} />}
        </TableRow>
      </TableHeader>

      {rows.length === 0 && empty ? (
        <TableEmpty
          colSpan={colCount}
          title={empty.title}
          body={empty.body}
          action={empty.action}
          variant={empty.variant}
        />
      ) : (
        <TableBody>
          {rows.map((b) => (
            <TableRow key={b.id}>
              <TableCell className="min-w-0" title={b.name}>
                <Link
                  href={`/buildings/${b.id}`}
                  className="block truncate font-medium text-brand-ink hover:underline"
                >
                  {b.name}
                </Link>
              </TableCell>
              {/* Area and governorate repeat down a run of rows and the filter
                  above states them in full, so an ellipsis costs nothing here
                  while a wrap costs every row of that area 15px of height. */}
              <TableCell muted className="truncate max-md:hidden" title={b.location}>
                {b.location}
              </TableCell>
              <TableCell numeric align="end">
                {b.totalUnits}
              </TableCell>
              <OccupancyCell occupancy={b.occupancy} locale={locale} />
              <TableCell className="truncate max-xl:hidden" title={b.ownerName ?? undefined}>
                {b.ownerName ? (
                  <>
                    {b.ownerName}
                    {b.ownerExtra > 0 && (
                      <span className="numeric text-muted-foreground">
                        {" "}
                        {t("ownersMore", { count: b.ownerExtra })}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-muted-foreground">{t("ownersNone")}</span>
                )}
              </TableCell>
              {canWrite && (
                <TableActionsCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rowActionsFor", { name: b.name })}
                        title={t("rowActions")}
                      >
                        <MoreHorizontalIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {/* router.push, not a <Link> child: DropdownMenuItem
                          renders its own label wrapper, so Slot cannot take an
                          anchor here (the menu primitive's own note). */}
                      <DropdownMenuItem
                        icon={<SquareArrowOutUpRightIcon aria-hidden />}
                        onSelect={() => router.push(`/buildings/${b.id}`)}
                      >
                        {t("open")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        icon={<PencilIcon aria-hidden />}
                        onSelect={() => router.push(`/buildings/${b.id}/edit`)}
                      >
                        {t("edit")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableActionsCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      )}
    </Table>
  )
}

/**
 * The occupancy figure. Plain ink while the building is letting; the overdue
 * tone, a glyph and a spoken label once it is not.
 */
const OccupancyCell = ({
  occupancy,
  locale,
}: {
  occupancy: number | null
  locale: Locale
}) => {
  const t = useTranslations("property.buildings")

  if (occupancy === null) {
    return (
      <TableCell numeric align="end" muted>
        –
      </TableCell>
    )
  }

  const low = occupancy < LOW_OCCUPANCY

  return (
    <TableCell numeric align="end">
      <span
        className={cn(
          "inline-flex items-center justify-end gap-1",
          low && "font-medium text-overdue"
        )}
        title={low ? t("occupancyLow") : undefined}
      >
        {low && (
          <>
            <TriangleAlertIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="sr-only">{t("occupancyLow")}</span>
          </>
        )}
        {formatPercent(occupancy, locale)}
      </span>
    </TableCell>
  )
}

/**
 * The card view of the same rows: every field it shows is a column the table
 * above already renders from the same query, and the occupancy carries the same
 * one conditional tone.
 */
export const BuildingsCards = ({
  rows,
  locale,
}: {
  rows: BuildingTableRow[]
  locale: Locale
}) => {
  const t = useTranslations("property.buildings")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((b) => (
        <ListCard key={b.id} href={`/buildings/${b.id}`} title={b.name}>
          <CardField label={t("columns.location")} className="text-muted-foreground">
            {b.location}
          </CardField>
          <CardField label={t("columns.units")} className="numeric">
            {b.totalUnits}
          </CardField>
          <CardField
            label={t("columns.occupancy")}
            className={cn(
              "numeric",
              b.occupancy !== null &&
                b.occupancy < LOW_OCCUPANCY &&
                "font-medium text-overdue"
            )}
          >
            {b.occupancy === null ? "–" : formatPercent(b.occupancy, locale)}
          </CardField>
          <CardField label={t("columns.owners")}>
            {b.ownerName ? (
              <span>
                {b.ownerName}
                {b.ownerExtra > 0 && (
                  <span className="numeric text-muted-foreground">
                    {" "}
                    {t("ownersMore", { count: b.ownerExtra })}
                  </span>
                )}
              </span>
            ) : (
              <span className="text-muted-foreground">{t("ownersNone")}</span>
            )}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
