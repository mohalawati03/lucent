"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  CheckIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { CardField, CardGrid, ListCard } from "@/components/shared/card-grid"
import { useSetParam } from "@/components/shared/use-set-param"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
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
} from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney } from "@/lib/format"
import { undoToast } from "@/lib/undo-toast"

import {
  restoreUtilityBill,
  setUtilityBillPaid,
  softDeleteUtilityBill,
} from "./actions"
import { billStatusIcon, billStatusTone } from "./status"

export type UtilityBillRow = {
  id: string
  type: string
  period_start: string
  period_end: string
  previous_reading: number | string | null
  current_reading: number | string | null
  amount_baisa: number | string
  due_date: string | null
  status: string
  responsible: string
  /* Set on the cross-unit list so each row names its unit; omitted on a unit
     page, where every row belongs to the unit already on screen. The number and
     the building are kept APART so the cell can decide which of the two gives
     way when the column runs out: see the Unit cell below. */
  unitNumber?: string
  buildingName?: string
  unitHref?: string
}

const consumptionOf = (
  prev: number | string | null,
  curr: number | string | null
): number | null => {
  if (prev == null || curr == null) return null
  const p = Number(prev)
  const c = Number(curr)
  if (!Number.isFinite(p) || !Number.isFinite(c)) return null
  return c - p
}

/**
 * A plain integer in the reader's own digits — Western in both scripts, which is
 * what this office reads.
 *
 * Inlined because lib/format exports a formatter for money, for a percentage and
 * for a date, but not for a bare number, and its `numberLocale` helper is
 * private; filter-bar.tsx and pagination.tsx each solve this with their own
 * private copy of the same three lines. That is a gap worth closing in
 * lib/format rather than a fourth time here — see the report.
 */
const formatCount = (value: number, locale: Locale): string =>
  new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM").format(value)

/**
 * THE UTILITY BILLS TABLE, on the /units pattern, and shared by two homes: the
 * cross-unit list at /utilities and a unit record's own Utilities section.
 *
 * ── what it is made of ───────────────────────────────────────────────────────
 * The Table primitive, nothing hand-built: the Dune header band closed by the
 * ledger edge, hairline rows, a real <colgroup> so the money column does not
 * move when one building has a long name, the amount at the inline end with
 * tabular figures, and the status in a fixed-width column as a chip that carries
 * a fill, a glyph AND a word.
 *
 * ── the meter reading is a column, not a footnote ────────────────────────────
 * Consumption used to hang under the period as a second line, which made every
 * row that had a reading taller than every row that did not. It is a figure, so
 * it now has a figure's column: tabular, at the inline end, alignable against
 * the rows above and below it. That also buys back a uniform row height.
 *
 * ── the column that is NOT here ──────────────────────────────────────────────
 * "Paid by". Eight columns plus the row menu ask for more than a 1366px laptop
 * has once the period carries two long dates, and the period is the column this
 * list is ordered by. Who pays is a property of the bill that the office narrows
 * BY rather than scans FOR, so it keeps its filter in the bar above and its
 * field on the bill's own form.
 *
 * ── why it is a client component ─────────────────────────────────────────────
 * The row menu, the paid toggle and the undo are all state. The DATA is still
 * fetched, filtered, sorted and paged on the SERVER and arrives as plain rows;
 * nothing here queries anything, and the period header only rewrites the query
 * string for the server to answer.
 */

export const UtilityBillsTable = ({
  rows,
  locale,
  canWrite,
  canManage,
  showUnit = false,
  dir,
  empty,
}: {
  rows: UtilityBillRow[]
  locale: Locale
  /** Staff on a writable org: the paid toggle and Edit. */
  canWrite: boolean
  /** Manager and up: delete. */
  canManage: boolean
  /** Name each row's unit. Off on a unit's own record page. */
  showUnit?: boolean
  /**
   * The server's current period order. Omit entirely on a record page, whose
   * section is a fixed newest-first read — a sort header that writes a param
   * the page does not read is how an office learns to distrust the controls.
   */
  dir?: "asc" | "desc"
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.utilities")
  const tType = useTranslations("property.utilities.type")
  const tStatus = useTranslations("property.utilities.billStatus")
  const router = useRouter()
  const { setParams } = useSetParam(["after", "before"])
  const [pending, startTransition] = React.useTransition()

  const sortable = dir !== undefined
  const showActions = canWrite || canManage

  /** One order, two directions: the keyset cursor rides on the old one, so
   *  `useSetParam` drops it. The page's own default (newest first) stays out of
   *  the URL. */
  const flipPeriod = () => setParams({ dir: dir === "asc" ? "" : "asc" })

  const togglePaid = (id: string, paid: boolean) =>
    startTransition(async () => {
      const result = await setUtilityBillPaid(id, !paid)
      if (!result.ok) {
        toast.error(t("actionFailed"))
        return
      }
      router.refresh()
      toast.success(t(paid ? "markedUnpaidToast" : "markedPaidToast"))
    })

  /** UNDO, NOT CONFIRM: the delete commits and the toast holds the door. */
  const removeBill = (id: string) =>
    startTransition(async () => {
      const result = await softDeleteUtilityBill(id)
      if (!result.ok) {
        toast.error(t("deleteFailed"))
        return
      }
      router.refresh()
      undoToast({
        message: t("deletedToast"),
        undoLabel: t("undo"),
        onUndo: () =>
          startTransition(async () => {
            const undone = await restoreUtilityBill(id)
            if (undone.ok) {
              toast.success(t("restoredToast"))
              router.refresh()
            } else toast.error(t("deleteFailed"))
          }),
      })
    })

  /**
   * FIT THE CARD, NEVER SCROLL IT (founder note 6). The widths live on the
   * header cells — under `table-fixed` the first row sizes the columns, so a
   * width and the `max-*:hidden` that retires its column travel together.
   * Every column but the period is measured; the period takes the remainder,
   * because it is the one cell whose length belongs to the calendar rather
   * than to the product — "1 September 2026 - 30 September 2026" is a third
   * longer than "1 May 2026 - 31 May 2026", and it is the column this list is
   * ordered by. When the card narrows, columns STEP OUT instead of the table
   * panning: the meter reading first (a derived figure, whole on the bill),
   * then the due date, then the unit. The type, the period, the amount and
   * whether it is paid never leave.
   */
  const colCount = 6 + (showUnit ? 1 : 0) + (showActions ? 1 : 0)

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
          <TableHead className="md:w-[6.5rem]">{t("columns.type")}</TableHead>
          {/* The steps follow the card, not the screen (founder, 2026-10-02):
              with the rail beside it a 1024px screen leaves this card ~740px,
              and the full set of fixed widths squeezed the period to nothing.
              Below lg the unit rides under the type; the due date steps out
              below xl and the consumption below 2xl — all on the bill. */}
          {showUnit && (
            <TableHead className="max-lg:hidden lg:w-40 xl:w-48">{t("columns.unit")}</TableHead>
          )}
          <TableHead
            sortDirection={sortable ? dir : undefined}
            onSort={sortable ? flipPeriod : undefined}
          >
            {t("columns.period")}
          </TableHead>
          <TableHead numeric align="end" className="max-2xl:hidden 2xl:w-[7.5rem]">
            {t("columns.consumption")}
          </TableHead>
          <TableHead money className="md:w-32">{t("columns.amount")}</TableHead>
          <TableHead className="md:w-32">{t("columns.status")}</TableHead>
          <TableHead numeric className="max-xl:hidden xl:w-[7.5rem]">
            {t("columns.due")}
          </TableHead>
          {showActions && <TableActionsHead label={t("rowActions")} />}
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
          {rows.map((b) => {
            const consumption = consumptionOf(b.previous_reading, b.current_reading)
            const paid = b.status === "paid"
            const unitLabel =
              [b.buildingName, b.unitNumber].filter(Boolean).join(" · ") || undefined
            const period = `${formatDate(b.period_start, locale)} – ${formatDate(
              b.period_end,
              locale
            )}`
            return (
              <TableRow key={b.id}>
                <TableCell className="min-w-0">
                  <span className="block truncate">{tType(b.type)}</span>
                  {showUnit && unitLabel && (
                    <span className="block truncate text-xs text-muted-foreground lg:hidden">
                      {unitLabel}
                    </span>
                  )}
                </TableCell>
                {showUnit && (
                  /* THE ONE COLUMN ALLOWED TO CLIP, and it clips from the far
                     end on purpose. The unit NUMBER is what identifies the row
                     and what the reader is looking for; the building repeats
                     down a whole run of rows and the filter above can state it
                     in full. So the number leads and never shrinks, and the
                     building name is the part an ellipsis takes — the previous
                     single "Building · Unit" string cut the number instead,
                     leaving "Mawaleh Residen…" on every row of that building.
                     The title attribute keeps the whole label a hover and
                     a screen reader away. */
                  <TableCell className="max-lg:hidden" title={unitLabel}>
                    <span className="flex items-baseline gap-1">
                      {b.unitHref ? (
                        <Link
                          href={b.unitHref}
                          className="numeric shrink-0 font-medium text-brand-ink hover:underline"
                        >
                          {b.unitNumber ?? "–"}
                        </Link>
                      ) : (
                        <span className="numeric shrink-0 font-medium">
                          {b.unitNumber ?? "–"}
                        </span>
                      )}
                      {b.buildingName && (
                        <span className="truncate text-muted-foreground">
                          {b.buildingName}
                        </span>
                      )}
                    </span>
                  </TableCell>
                )}
                <TableCell numeric className="truncate" title={period}>
                  {period}
                </TableCell>
                <TableCell
                  numeric
                  align="end"
                  className="max-2xl:hidden"
                  muted={consumption == null}
                  title={
                    consumption == null
                      ? undefined
                      : t("consumptionValue", { n: consumption })
                  }
                >
                  {consumption == null ? "–" : formatCount(consumption, locale)}
                </TableCell>
                <TableCell money>{formatMoney(b.amount_baisa, locale)}</TableCell>
                <TableCell>
                  <StatusChip
                    status={billStatusTone(b.status)}
                    icon={billStatusIcon(b.status)}
                    label={tStatus(b.status)}
                  />
                </TableCell>
                <TableCell numeric nowrap className="max-xl:hidden" muted={!b.due_date}>
                  {formatDate(b.due_date, locale)}
                </TableCell>
                {showActions && (
                  <TableActionsCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("rowActionsFor", {
                            unit: unitLabel ?? tType(b.type),
                          })}
                          title={t("rowActions")}
                        >
                          <MoreHorizontalIcon aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canWrite && (
                          <>
                            <DropdownMenuItem
                              icon={
                                paid ? (
                                  <RotateCcwIcon className="rtl:-scale-x-100" aria-hidden />
                                ) : (
                                  <CheckIcon aria-hidden />
                                )
                              }
                              disabled={pending}
                              onSelect={() => togglePaid(b.id, paid)}
                            >
                              {paid ? t("markUnpaid") : t("markPaid")}
                            </DropdownMenuItem>
                            {/* router.push, not a <Link> child: DropdownMenuItem
                                renders its own label wrapper, so Slot cannot
                                take an anchor here. */}
                            <DropdownMenuItem
                              icon={<PencilIcon aria-hidden />}
                              onSelect={() => router.push(`/utilities/${b.id}/edit`)}
                            >
                              {t("edit")}
                            </DropdownMenuItem>
                          </>
                        )}
                        {canManage && (
                          <>
                            {canWrite && <DropdownMenuSeparator />}
                            <DropdownMenuItem
                              variant="destructive"
                              icon={<Trash2Icon aria-hidden />}
                              disabled={pending}
                              onSelect={() => removeBill(b.id)}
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
  )
}

/**
 * The card view of the same rows (§12), so the utilities list joins the
 * table ⇄ cards switch every other register offers (note 59). The exact row
 * objects the table received, nothing widened; the card's title is the bill's
 * type and its link goes where the table's one link has always gone — the
 * unit the bill belongs to, which is the bill's home in this product (a bill
 * has an edit form, not a record page). Actions stay on the table rows; a
 * card is a reading surface.
 */
export const UtilityBillsCards = ({
  rows,
  locale,
}: {
  rows: UtilityBillRow[]
  locale: Locale
}) => {
  const t = useTranslations("property.utilities")
  const tType = useTranslations("property.utilities.type")
  const tStatus = useTranslations("property.utilities.billStatus")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((b) => {
        const unitLabel =
          [b.buildingName, b.unitNumber].filter(Boolean).join(" · ") || "–"
        const period = `${formatDate(b.period_start, locale)} – ${formatDate(
          b.period_end,
          locale
        )}`
        return (
          <ListCard
            key={b.id}
            href={b.unitHref ?? "/utilities"}
            title={tType(b.type)}
            badges={
              <StatusChip
                status={billStatusTone(b.status)}
                icon={billStatusIcon(b.status)}
                label={tStatus(b.status)}
              />
            }
          >
            <CardField label={t("columns.unit")} className="numeric">
              {unitLabel}
            </CardField>
            <CardField label={t("columns.period")} className="numeric">
              {period}
            </CardField>
            <CardField label={t("columns.amount")} className="numeric font-medium">
              {formatMoney(b.amount_baisa, locale)}
            </CardField>
            <CardField
              label={t("columns.due")}
              className={b.due_date ? "numeric" : "text-muted-foreground"}
            >
              {formatDate(b.due_date, locale)}
            </CardField>
          </ListCard>
        )
      })}
    </CardGrid>
  )
}
