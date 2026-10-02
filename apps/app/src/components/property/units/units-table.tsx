"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { MoreHorizontalIcon, PencilIcon, SquareArrowOutUpRightIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import type { Locale } from "@/i18n/config"
import { baisaToOmrInput, formatMoney } from "@/lib/format"
import { undoToast } from "@/lib/undo-toast"
import { BulkAction, BulkPill } from "@/components/shared/bulk-pill"
import { CardGrid, CardField, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import { inputVariants } from "@/components/ui/input"
import { StatusChip } from "@/components/ui/status-chip"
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
  TableSelectCell,
  TableSelectHead,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

import { restoreUnit, softDeleteUnit, updateUnitRent } from "./actions"
import { UnitStatusBadge } from "./unit-status-badge"
import type { UnitStatus, UnitType } from "./schema"

export type UnitTableRow = {
  id: string
  unit_number: string
  floor: number | null
  type: UnitType
  bedrooms: number | null
  bathrooms: number | null
  area_sqm: number | null
  status: UnitStatus
  market_rent_baisa: number
  buildingName?: string
  tenantName?: string | null
  /** Archived (0051): sold or ended, kept for the record. */
  archived?: boolean
}

export type UnitSortField = "unit" | "rent" | "area"

/**
 * THE UNITS TABLE — the shape the other eight collection lists are meant to
 * copy, so what is decided here is decided nine times.
 *
 * ── what it is made of ───────────────────────────────────────────────────────
 * The Table primitive, nothing hand-built: the Dune header band closed by the
 * ledger edge, hairline rows at 12px vertical padding, a real <colgroup> so a
 * column does not re-flow when one tenant has a long name, money to the inline
 * end with tabular figures, and the status in a fixed-width column as a chip
 * that carries an icon and a word (never hue alone, §8.4.1).
 *
 * ── why it is a client component ─────────────────────────────────────────────
 * Selection, the row menu and the inline rent edit are all state. The DATA is
 * still fetched, filtered, sorted and paged on the SERVER (§13) and arrives as
 * plain rows; nothing here queries anything, and the sort headers only rewrite
 * the query string for the server to answer.
 *
 * ── everything is opt-in, because this table has two homes ───────────────────
 * The building record page renders the same component for one building's units.
 * It gets no selection column, no row menu, no sortable headers and no inline
 * edit, because none of those mean anything there — a sort header that writes a
 * param the page does not read is exactly how an office learns to distrust the
 * controls, and that is what the previous version shipped there.
 */

export const UnitsTable = ({
  rows,
  locale,
  showBuilding = false,
  selectable = false,
  canWrite = false,
  canManage = false,
  sort,
  dir = "asc",
  empty,
}: {
  rows: UnitTableRow[]
  locale: Locale
  showBuilding?: boolean
  /** The selection column and the bulk pill. Off on a record page. */
  selectable?: boolean
  /** Staff on a writable org: the row menu's Edit and the inline rent field. */
  canWrite?: boolean
  /** Manager and up: delete, single and bulk. */
  canManage?: boolean
  /** The server's current order. Omit entirely for a table that does not sort. */
  sort?: UnitSortField
  dir?: "asc" | "desc"
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.units")
  const router = useRouter()
  const { setParams } = useSetParam(["after", "before"])
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [pending, startTransition] = React.useTransition()

  const sortable = sort !== undefined
  const pageIds = rows.map((row) => row.id)
  const selectedOnPage = pageIds.filter((id) => selected.has(id))
  const allSelected = pageIds.length > 0 && selectedOnPage.length === pageIds.length

  const toggleRow = (id: string) =>
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const toggleAll = () =>
    setSelected((previous) => {
      const next = new Set(previous)
      if (allSelected) for (const id of pageIds) next.delete(id)
      else for (const id of pageIds) next.add(id)
      return next
    })

  const clearSelection = () => setSelected(new Set())

  /**
   * Ordering. The active column flips; a new column starts at the page's own
   * default direction rather than inheriting the previous column's, and both
   * defaults stay OUT of the URL so the common view has a clean one. The keyset
   * cursor rides on the old order, so `useSetParam` drops it.
   */
  const applySort = (field: UnitSortField) => {
    const active = sort === field
    const next = active ? (dir === "asc" ? "desc" : "asc") : "asc"
    setParams({
      sort: field === "unit" ? "" : field,
      dir: next === "asc" ? "" : next,
    })
  }

  const sortState = (field: UnitSortField) =>
    sortable ? (sort === field ? dir : false) : undefined

  /** UNDO, NOT CONFIRM (§10): the delete commits and the toast holds the door. */
  const removeUnits = (ids: string[]) =>
    startTransition(async () => {
      const results = await Promise.all(ids.map((id) => softDeleteUnit(id)))
      const done = ids.filter((_, index) => results[index]?.ok)
      if (done.length === 0) {
        toast.error(t("deleteFailed"))
        return
      }
      clearSelection()
      router.refresh()
      undoToast({
        // `count` selects the Arabic plural form; `n` carries the FIGURE as a
        // string, because ICU's own `#` would set it in Arabic-Indic digits and
        // this office reads Western ones (§5).
        message:
          done.length === 1
            ? t("deletedToast")
            : t("deletedManyToast", { count: done.length, n: String(done.length) }),
        undoLabel: t("undo"),
        onUndo: () =>
          startTransition(async () => {
            const undone = await Promise.all(done.map((id) => restoreUnit(id)))
            if (undone.every((result) => result.ok)) {
              toast.success(
                done.length === 1
                  ? t("restoredToast")
                  : t("restoredManyToast", {
                      count: done.length,
                      n: String(done.length),
                    })
              )
              router.refresh()
            } else toast.error(t("deleteFailed"))
          }),
      })
    })

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells now — under `table-fixed` the first row is what sizes the
   * columns, so a width and the `max-*:hidden` that retires its column travel
   * together and can never fall out of step the way a <colgroup> does when a
   * column leaves the layout at one breakpoint.
   *
   * Every column but ONE is measured; the tenant takes the remainder, because
   * a person's name is the cell whose length belongs to the office rather
   * than to the product. When the card narrows, columns STEP OUT instead of
   * the table panning: floor and area first (properties of the unit, whole on
   * the card view and the record), then building and type. What never leaves
   * is what the office scans this list FOR: the unit, its status, its tenant
   * and its rent.
   *
   * The widths are gated to md and up (`md:w-*`) on every list table: below
   * md the surviving columns simply share the row and truncate, because a
   * fixed-layout table whose stated widths exceed its box grows PAST the box
   * — which would be sideways overflow on the one class of screen that has no
   * room to give.
   */
  const colCount =
    7 +
    (selectable ? 1 : 0) +
    (showBuilding ? 1 : 0) +
    (canWrite || canManage ? 1 : 0)

  const floorLabel = (floor: number | null) =>
    floor == null
      ? "–"
      : floor === 0
        ? t("floorGround")
        : floor < 0
          ? t("floorBasement", { n: Math.abs(floor) })
          : String(floor)

  return (
    <>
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
            {selectable && (
              <TableSelectHead
                label={t("selectAllLabel")}
                checked={
                  allSelected
                    ? true
                    : selectedOnPage.length > 0
                      ? "indeterminate"
                      : false
                }
                onCheckedChange={toggleAll}
              />
            )}
            <TableHead
              className="md:w-24"
              sortDirection={sortState("unit")}
              onSort={sortable ? () => applySort("unit") : undefined}
            >
              {t("columns.number")}
            </TableHead>
            {/* The steps follow the card, not the screen (founder, 2026-10-02):
                with the rail beside it a 1024px screen leaves this card ~740px,
                and the full set of fixed widths squeezed the tenant to nothing.
                Below xl the building rides under the unit number and the type
                steps out; the floor waits for 2xl — all are on the record. */}
            {showBuilding && (
              <TableHead className="max-xl:hidden xl:w-40">
                {t("columns.building")}
              </TableHead>
            )}
            <TableHead className="md:w-36">{t("columns.status")}</TableHead>
            <TableHead>{t("columns.tenant")}</TableHead>
            <TableHead
              money
              className="md:w-32"
              sortDirection={sortState("rent")}
              onSort={sortable ? () => applySort("rent") : undefined}
            >
              {t("columns.rent")}
            </TableHead>
            <TableHead numeric className="max-2xl:hidden 2xl:w-20">
              {t("columns.floor")}
            </TableHead>
            <TableHead className="max-xl:hidden xl:w-24">{t("columns.type")}</TableHead>
            {/* Beds and baths are NOT here, and that is the deliberate part of
                "deliberate column widths": the ten columns this list used to
                carry ask for 1122px of a laptop that has 1060, so every row
                wrapped to two lines in English. The office scans this list for
                status, tenant and rent; the room count is a property of the
                unit, and it keeps its place on the card and on the record. */}
            <TableHead
              numeric
              align="end"
              className="md:w-[5.5rem] max-xl:hidden"
              sortDirection={sortState("area")}
              onSort={sortable ? () => applySort("area") : undefined}
            >
              {t("columns.area")}
            </TableHead>
            {(canWrite || canManage) && <TableActionsHead label={t("rowActions")} />}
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
            {rows.map((unit) => {
              const isSelected = selected.has(unit.id)
              return (
                <TableRow key={unit.id} selected={isSelected}>
                  {selectable && (
                    <TableSelectCell
                      label={t("selectRowLabel", { number: unit.unit_number })}
                      checked={isSelected}
                      onCheckedChange={() => toggleRow(unit.id)}
                    />
                  )}
                  <TableCell className="min-w-0">
                    <Link
                      href={`/units/${unit.id}`}
                      className="numeric block truncate font-medium text-brand-ink hover:underline"
                    >
                      {unit.unit_number}
                    </Link>
                    {showBuilding && unit.buildingName && (
                      <span
                        className="block truncate text-xs text-muted-foreground xl:hidden"
                        title={unit.buildingName}
                      >
                        {unit.buildingName}
                      </span>
                    )}
                  </TableCell>
                  {showBuilding && (
                    /* Allowed to clip: it repeats down a run of rows and the
                       filter panel states it in full, so an ellipsis costs
                       nothing here — while a wrap costs every row of that
                       building 15px of height. `title` keeps the whole name a
                       hover and a screen reader away. */
                    <TableCell
                      muted
                      className="truncate max-xl:hidden"
                      title={unit.buildingName}
                    >
                      {unit.buildingName ?? "–"}
                    </TableCell>
                  )}
                  <TableCell>
                    {unit.archived ? (
                      <StatusChip status="neutral" label={t("archivedChip")} />
                    ) : (
                      <UnitStatusBadge
                        status={unit.status}
                        label={t(`status.${unit.status}`)}
                      />
                    )}
                  </TableCell>
                  <TableCell className="truncate" title={unit.tenantName ?? undefined}>
                    {unit.tenantName ?? (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </TableCell>
                  <RentCell
                    unit={unit}
                    locale={locale}
                    editable={canWrite}
                    onSaved={() => router.refresh()}
                  />
                  <TableCell numeric className="max-2xl:hidden">
                    {floorLabel(unit.floor)}
                  </TableCell>
                  <TableCell className="max-xl:hidden">{t(`type.${unit.type}`)}</TableCell>
                  <TableCell numeric align="end" className="max-xl:hidden">
                    {unit.area_sqm != null ? t("areaValue", { n: unit.area_sqm }) : "–"}
                  </TableCell>
                  {(canWrite || canManage) && (
                    <TableActionsCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("rowActionsFor", { number: unit.unit_number })}
                            title={t("rowActions")}
                          >
                            <MoreHorizontalIcon aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {/* router.push, not a <Link> child: DropdownMenuItem
                              renders its own label wrapper, so Slot cannot take
                              an anchor here (the menu primitive's own note). */}
                          <DropdownMenuItem
                            icon={<SquareArrowOutUpRightIcon aria-hidden />}
                            onSelect={() => router.push(`/units/${unit.id}`)}
                          >
                            {t("open")}
                          </DropdownMenuItem>
                          {canWrite && (
                            <DropdownMenuItem
                              icon={<PencilIcon aria-hidden />}
                              onSelect={() => router.push(`/units/${unit.id}/edit`)}
                            >
                              {t("edit")}
                            </DropdownMenuItem>
                          )}
                          {canManage && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                icon={<Trash2Icon aria-hidden />}
                                disabled={pending}
                                onSelect={() => removeUnits([unit.id])}
                              >
                                {t("delete")}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableActionsCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        )}
      </Table>

      {selectable && (
        <BulkPill
          count={selected.size}
          onClear={clearSelection}
          label={t("selectionRegion")}
        >
          {canManage && (
            <BulkAction
              tone="destructive"
              disabled={pending}
              onClick={() => removeUnits([...selected])}
            >
              <Trash2Icon aria-hidden />
              {t("delete")}
            </BulkAction>
          )}
        </BulkPill>
      )}
    </>
  )
}

/**
 * INLINE EDITING (§7.1), for the one field the brief names: the rent.
 *
 * Changing one number must not cost a page, a form and two navigations, so the
 * cell itself becomes the field: click it (or reach it with the keyboard — it is
 * a real button, in the natural tab order), type, Enter. Escape abandons.
 *
 * It commits through `updateUnitRent`, a narrow action added beside the form's
 * own: the existing `updateUnit` takes the WHOLE unit form, and calling it from
 * here with the six columns this list holds would blank the notes, the meter
 * accounts and the furnished flag — an inline edit that silently deletes data is
 * worse than no inline edit. The narrow action reuses the same role check, the
 * same read-only guard and the same money conversion (§7 money is converted on
 * the server, never in the browser).
 *
 * The change is REVERSIBLE rather than confirmed (§10): the toast holds the old
 * figure for ten seconds and writes it back if it is asked to.
 */
const RentCell = ({
  unit,
  locale,
  editable,
  onSaved,
}: {
  unit: UnitTableRow
  locale: Locale
  editable: boolean
  onSaved: () => void
}) => {
  const t = useTranslations("property.units")
  const [baisa, setBaisa] = React.useState(unit.market_rent_baisa)
  const [editing, setEditing] = React.useState(false)
  const [saving, setSaving] = React.useState(false)

  /* The cell holds the figure locally so a save shows instantly, and the SERVER
     row wins the moment a new one arrives — adjusted during render against the
     last value seen (React's own "state derived from props" pattern) rather
     than in an effect, which would render the stale figure for a frame first. */
  const [serverBaisa, setServerBaisa] = React.useState(unit.market_rent_baisa)
  if (serverBaisa !== unit.market_rent_baisa) {
    setServerBaisa(unit.market_rent_baisa)
    setBaisa(unit.market_rent_baisa)
  }

  const label = baisa > 0 ? formatMoney(baisa, locale) : "–"

  const commit = async (raw: string) => {
    const previous = baisa
    const previousInput = baisaToOmrInput(previous)
    if (raw.trim() === previousInput || raw.trim() === "") {
      setEditing(false)
      return
    }
    setSaving(true)
    const result = await updateUnitRent(unit.id, raw)
    setSaving(false)
    if (!result.ok || result.baisa === undefined) {
      toast.error(t(result.message === "invalid" ? "rentInvalid" : "rentFailed"))
      return
    }
    setBaisa(result.baisa)
    setEditing(false)
    onSaved()
    undoToast({
      message: t("rentSavedToast", { number: unit.unit_number }),
      undoLabel: t("undo"),
      onUndo: async () => {
        const undone = await updateUnitRent(unit.id, previousInput)
        if (undone.ok && undone.baisa !== undefined) {
          setBaisa(undone.baisa)
          onSaved()
        } else toast.error(t("rentFailed"))
      },
    })
  }

  if (!editable) {
    return (
      <TableCell money>
        {label}
      </TableCell>
    )
  }

  /* px-0 py-0, not p-0: tailwind-merge resolves the same properties, and the
     cell hands its whole box to the control so the target is the cell rather
     than a glyph inside it. The control restores the cell's own padding, so the
     row height is identical to a row that cannot be edited. */
  return (
    <TableCell money className="px-0 py-0">
      {editing ? (
        <input
          autoFocus
          type="text"
          inputMode="decimal"
          defaultValue={baisaToOmrInput(baisa)}
          disabled={saving}
          aria-label={t("editRentLabel", { number: unit.unit_number })}
          onBlur={(event) => void commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              void commit(event.currentTarget.value)
            }
            if (event.key === "Escape") {
              event.preventDefault()
              setEditing(false)
            }
          }}
          className={cn(
            inputVariants({ inputSize: "sm" }),
            "numeric mx-2 my-1.5 w-[calc(100%-1rem)] text-end"
          )}
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          title={t("editRentLabel", { number: unit.unit_number })}
          /* The whole cell is the target — no 20px pencil to hit — and it is
             colourless at rest: an editable number is not a problem (§6). The
             affordance appears with the row's own hover, in the brand wash the
             rest of the app uses for "you may act here". */
          className="numeric flex w-full cursor-pointer items-center justify-end rounded-sm px-3 py-3 text-end outline-none transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {label}
        </button>
      )}
    </TableCell>
  )
}

/**
 * The card view of the same rows (§12): every field it shows is a column the
 * table above already renders from the same query — nothing wider. Selection,
 * the row menu and the inline edit stay table affordances.
 */
export const UnitsCards = ({
  rows,
  locale,
  showBuilding = false,
}: {
  rows: UnitTableRow[]
  locale: Locale
  showBuilding?: boolean
}) => {
  const t = useTranslations("property.units")

  const floorLabel = (floor: number | null) =>
    floor == null
      ? "–"
      : floor === 0
        ? t("floorGround")
        : floor < 0
          ? t("floorBasement", { n: Math.abs(floor) })
          : String(floor)

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((u) => (
        <ListCard
          key={u.id}
          href={`/units/${u.id}`}
          title={u.unit_number}
          titleClassName="numeric"
          badges={
            u.archived ? (
              <StatusChip status="neutral" label={t("archivedChip")} />
            ) : (
              <UnitStatusBadge status={u.status} label={t(`status.${u.status}`)} />
            )
          }
        >
          {showBuilding && (
            <CardField label={t("columns.building")}>{u.buildingName ?? "–"}</CardField>
          )}
          <CardField label={t("columns.tenant")}>
            {u.tenantName ?? <span className="text-muted-foreground">–</span>}
          </CardField>
          <CardField label={t("columns.rent")} className="numeric">
            {u.market_rent_baisa > 0 ? formatMoney(u.market_rent_baisa, locale) : "–"}
          </CardField>
          <CardField label={t("columns.type")}>{t(`type.${u.type}`)}</CardField>
          {/* The room count the table gave up its column for. A card has the
              room a 1366px table row does not. */}
          <CardField label={t("columns.bedsBaths")} className="numeric">
            {u.bedrooms ?? "–"} / {u.bathrooms ?? "–"}
          </CardField>
          <CardField label={t("columns.floor")} className="numeric">
            {floorLabel(u.floor)}
          </CardField>
          <CardField label={t("columns.area")} className="numeric">
            {u.area_sqm != null ? t("areaValue", { n: u.area_sqm }) : "–"}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
