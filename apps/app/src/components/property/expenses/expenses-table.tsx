"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  CheckIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PencilIcon,
  RepeatIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import type { Locale } from "@/i18n/config"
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
import { formatDate, formatMoney } from "@/lib/format"
import { undoToast } from "@/lib/undo-toast"

import { restoreExpense, softDeleteExpense } from "./actions"
import { ExpenseCategoryBadge } from "./category-badge"
import type { ExpenseCategory } from "./schema"

export type ExpenseRow = {
  id: string
  expense_date: string
  category: ExpenseCategory
  buildingName: string
  unitNumber: string | null
  vendor: string | null
  amount_baisa: number
  tax_baisa: number
  billable_to_owner: boolean
  hasInvoice: boolean
  /** A recurring expense, or one repeat of one (0056). */
  recurring: boolean
}

/**
 * THE EXPENSES TABLE, rebuilt on the units pattern (the stage 5 template).
 *
 * The Table primitive, nothing hand-built: the Dune header band closed by the
 * ledger edge, hairline rows at 12px vertical padding, a real <colgroup> so a
 * column does not re-flow when one vendor has a long name, and the charge to the
 * inline end with tabular figures. The amount shown is the charge itself
 * (amount + tax) — the figure that flows to the owner statement.
 *
 * ── nothing on this page is a problem, so nothing on it is coloured ──────────
 * A recorded cost needs nobody to act. The eight categories read in the quiet
 * outline pill, told apart by their own icon and word rather than by hue (§6,
 * §8.4.1), and the two flag columns are glyphs in the page's own ink with a
 * screen-reader word beside them. Billable-to-owner used to be a GREEN tick, and
 * it is true of 46 of this office's 49 expenses — a healthy majority of rows
 * carrying a status colour, which is the one thing §6 rules out. It is now the
 * same tick in plain ink: still a glyph, still a word, no longer a signal.
 *
 * ── why it is a client component ─────────────────────────────────────────────
 * The row menu, the delete-with-undo and the sort header are all state or
 * handlers. The DATA is still fetched, filtered, sorted and paged on the SERVER
 * (§13) and arrives as plain rows.
 */

export const ExpensesTable = ({
  rows,
  locale,
  dir = "desc",
  canWrite = false,
  empty,
}: {
  rows: ExpenseRow[]
  locale: Locale
  /** The server's current order on `expense_date`. */
  dir?: "asc" | "desc"
  /** A writable org: the row menu's Edit and Delete. The page is manager-only. */
  canWrite?: boolean
  /** Rendered inside the table's own body, so the head and the widths survive. */
  empty?: {
    title: string
    body?: string
    action?: React.ReactNode
    variant?: "empty" | "filtered"
  }
}) => {
  const t = useTranslations("property.expenses")
  const router = useRouter()
  const { setParams } = useSetParam(["after", "before"])
  const [pending, startTransition] = React.useTransition()

  /**
   * Ordering. This list sorts one way — by the date the cost was incurred — so
   * the header is a direction toggle, and the page's own default (newest first)
   * stays OUT of the URL so the common view has a clean one. The keyset cursor
   * rides on the old order, so `useSetParam` drops it.
   */
  const toggleDate = () => setParams({ dir: dir === "desc" ? "asc" : "" })

  /** UNDO, NOT CONFIRM (§10): the delete commits and the toast holds the door. */
  const removeOne = (row: ExpenseRow) =>
    startTransition(async () => {
      const result = await softDeleteExpense(row.id)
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
            const undone = await restoreExpense(row.id)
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
   * Every column but ONE is measured; the VENDOR takes the remainder, because
   * a supplier's name is the cell whose length belongs to the office rather
   * than to the product. When the card narrows, columns STEP OUT instead of
   * the table panning: the two glyph flags and the unit first (the unit cell
   * says "Building-level" in Arabic — 'على مستوى المبنى' — which is why it
   * keeps 8.5rem while it is present), then the building, then the vendor.
   * The date, the category and the charge itself never leave.
   */
  const colCount = 8 + (canWrite ? 1 : 0)

  return (
    <Table
      label={t("title")}
      className="table-fixed"
      surface="plane"
    >
      <TableHeader>
        <TableRow interactive={false}>
          {/* Column priority: date, category and amount lead — the essentials
              every width keeps. */}
          <TableHead className="md:w-[7.5rem]" sortDirection={dir} onSort={toggleDate}>
            {t("cols.date")}
          </TableHead>
          <TableHead className="md:w-[9.5rem]">{t("cols.category")}</TableHead>
          <TableHead money className="md:w-32">{t("cols.amount")}</TableHead>
          <TableHead className="md:w-32 max-lg:hidden">{t("cols.building")}</TableHead>
          <TableHead className="md:w-[8.5rem] max-xl:hidden">{t("cols.unit")}</TableHead>
          <TableHead className="max-md:hidden">{t("cols.vendor")}</TableHead>
          {/* 7rem, not 5.5: 'قابل للتحميل' wrapped to a second line and grew
              the whole header band, so this page's header sat taller than the
              other two. */}
          <TableHead align="center" className="md:w-[7rem] max-xl:hidden">
            {t("cols.billable")}
          </TableHead>
          <TableHead align="center" className="md:w-20 max-xl:hidden">
            {t("cols.invoice")}
          </TableHead>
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
          {rows.map((e) => (
            <TableRow key={e.id}>
              <TableCell nowrap>
                <Link
                  href={`/expenses/${e.id}`}
                  className="numeric font-medium text-brand-ink hover:underline"
                >
                  {formatDate(e.expense_date, locale)}
                </Link>
                {e.recurring && (
                  <>
                    <RepeatIcon
                      className="ms-1.5 inline size-3.5 align-[-2px] text-muted-foreground"
                      aria-hidden
                    />
                    <span className="sr-only">{t("recurringMark")}</span>
                  </>
                )}
              </TableCell>
              <TableCell>
                <ExpenseCategoryBadge
                  category={e.category}
                  label={t(`category.${e.category}`)}
                />
              </TableCell>
              <TableCell money className="font-medium">
                {formatMoney(e.amount_baisa + e.tax_baisa, locale)}
              </TableCell>
              {/* The one column allowed to clip. It repeats down a run of rows
                  and the filter above states it in full, so an ellipsis costs
                  nothing here — while a wrap costs every row of that building
                  15px of height. `title` keeps the whole name a hover and a
                  screen reader away. */}
              <TableCell
                dir="auto"
                muted
                className="truncate max-lg:hidden"
                title={e.buildingName || undefined}
              >
                {e.buildingName || "–"}
              </TableCell>
              <TableCell className="truncate max-xl:hidden">
                {e.unitNumber ? (
                  <span className="numeric">{e.unitNumber}</span>
                ) : (
                  <span className="text-muted-foreground">{t("buildingLevel")}</span>
                )}
              </TableCell>
              <TableCell
                dir="auto"
                muted
                className="truncate max-md:hidden"
                title={e.vendor ?? undefined}
              >
                {e.vendor || "–"}
              </TableCell>
              <TableCell align="center" className="max-xl:hidden">
                {e.billable_to_owner ? (
                  <>
                    <CheckIcon className="inline size-4" aria-hidden />
                    <span className="sr-only">{t("billableYes")}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden className="text-muted-foreground">
                      –
                    </span>
                    <span className="sr-only">{t("billableNo")}</span>
                  </>
                )}
              </TableCell>
              <TableCell align="center" className="max-xl:hidden">
                {e.hasInvoice ? (
                  <>
                    <PaperclipIcon
                      className="inline size-4 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="sr-only">{t("invoiceAttached")}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden className="text-muted-foreground">
                      –
                    </span>
                    <span className="sr-only">{t("invoiceNone")}</span>
                  </>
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
                        aria-label={t("rowActionsFor", {
                          date: formatDate(e.expense_date, locale),
                        })}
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
                        onSelect={() => router.push(`/expenses/${e.id}`)}
                      >
                        {t("open")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        icon={<PencilIcon aria-hidden />}
                        onSelect={() => router.push(`/expenses/${e.id}/edit`)}
                      >
                        {t("edit")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        icon={<Trash2Icon aria-hidden />}
                        disabled={pending}
                        onSelect={() => removeOne(e)}
                      >
                        {t("delete")}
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
 * The card view of the same rows (§12). The whole surface is manager-only (the
 * page requires the role before any query runs), so every field here is one the
 * manager's table already shows.
 */
export const ExpensesCards = ({
  rows,
  locale,
}: {
  rows: ExpenseRow[]
  locale: Locale
}) => {
  const t = useTranslations("property.expenses")

  return (
    <CardGrid surface="plane" label={t("title")}>
      {rows.map((e) => (
        <ListCard
          key={e.id}
          href={`/expenses/${e.id}`}
          title={formatDate(e.expense_date, locale)}
          titleClassName="numeric"
          badges={
            <ExpenseCategoryBadge
              category={e.category}
              label={t(`category.${e.category}`)}
            />
          }
        >
          <CardField label={t("cols.amount")} className="numeric font-medium">
            {formatMoney(e.amount_baisa + e.tax_baisa, locale)}
          </CardField>
          <CardField label={t("cols.building")}>{e.buildingName || "–"}</CardField>
          <CardField label={t("cols.unit")}>
            {e.unitNumber ? (
              <span className="numeric">{e.unitNumber}</span>
            ) : (
              <span className="text-muted-foreground">{t("buildingLevel")}</span>
            )}
          </CardField>
          <CardField label={t("cols.vendor")} className="text-muted-foreground">
            {e.vendor || "–"}
          </CardField>
          <CardField label={t("cols.billable")}>
            {e.billable_to_owner ? t("billableYes") : t("billableNo")}
          </CardField>
          <CardField label={t("cols.invoice")}>
            {e.hasInvoice ? (
              <>
                <PaperclipIcon
                  className="inline size-4 text-muted-foreground"
                  aria-hidden
                />
                <span className="sr-only">{t("invoiceAttached")}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{t("invoiceNone")}</span>
            )}
          </CardField>
        </ListCard>
      ))}
    </CardGrid>
  )
}
