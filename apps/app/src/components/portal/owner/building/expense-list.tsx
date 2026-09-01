import { getTranslations } from "next-intl/server"

import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney } from "@/lib/format"

import type { OwnerBuildingExpense } from "./building-data"

/**
 * Expenses charged against the building (§9), each the owner's share, most
 * recent first — the office's own expense register, on `ui/table`'s borderless
 * plane, so a landlord's costs and the manager's costs are the same picture.
 *
 * Whether an expense is billable to the owner rides the category cell as a quiet
 * outline tag: a landlord reading their statement needs to know which costs come
 * out of their money and which the office or tenant carries, and it is the kind
 * of fact that must not be a colour alone (§3), so it is a word. Read-only.
 *
 * ── three columns, and the date leads ───────────────────────────────────────
 * Date, what it was, what it cost — the whole register at 360px with nothing
 * stepping out. The vendor and the unit are the row's quiet second line under
 * the category, because they qualify the "what" rather than being columns the
 * eye tracks down.
 */
export const ExpenseList = async ({
  expenses,
  locale,
}: {
  expenses: OwnerBuildingExpense[]
  locale: Locale
}) => {
  const t = await getTranslations("portal.owner.building")
  const tCat = await getTranslations("portal.owner.statement.categories")

  return (
    <Table label={t("expenses.heading")} surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead numeric className="md:w-[7.5rem]">
            {t("expenses.cols.date")}
          </TableHead>
          <TableHead>{t("expenses.cols.category")}</TableHead>
          <TableHead money className="md:w-36">
            {t("expenses.cols.amount")}
          </TableHead>
        </TableRow>
      </TableHeader>

      {expenses.length === 0 ? (
        <TableEmpty
          colSpan={3}
          title={t("expenses.emptyTitle")}
          body={t("expenses.emptyBody")}
        />
      ) : (
        <TableBody>
          {expenses.map((expense) => {
            const detail = [
              expense.vendor,
              expense.unitNumber
                ? t("units.unitLabel", { number: expense.unitNumber })
                : null,
            ]
              .filter(Boolean)
              .join(" · ")
            return (
              <TableRow key={expense.expenseId}>
                <TableCell numeric className="align-top">
                  {formatDate(expense.expenseDate, locale)}
                </TableCell>
                <TableCell className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-foreground">
                      {tCat(expense.category)}
                    </span>
                    {expense.billableToOwner && (
                      <Badge variant="outline">{t("expenses.billableToOwner")}</Badge>
                    )}
                  </div>
                  {detail && (
                    <span
                      dir="auto"
                      title={detail}
                      className="block truncate text-xs text-muted-foreground"
                    >
                      {detail}
                    </span>
                  )}
                </TableCell>
                <TableCell money className="align-top">
                  {formatMoney(expense.shareBaisa, locale)}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      )}
    </Table>
  )
}
