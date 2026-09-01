"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

import { expenseCategories } from "./schema"

/**
 * The expenses list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it — the CATEGORY and the BUILDING the brief names, plus
 * billable-to-owner and a spend-date range folded into one control with presets.
 *
 * Everything it offers is something the SERVER already reads
 * (expenses/page.tsx), under the param names the page has always read, so a
 * bookmarked filter still opens the same rows — `q` included, which the server
 * reads over the vendor, the invoice number and the notes. A control that
 * writes a param the page ignores is exactly how an office learns not to trust
 * the controls, so there is not one here.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 *
 * Nothing here filters anything: every change rewrites the query string and the
 * server re-fetches with the new filter and a fresh keyset (§13). `FilterBar`
 * drops both cursors on every change, so the office lands on the first page of
 * the new result rather than in the middle of the old one.
 */
export const ExpensesFilters = ({
  buildings,
  category,
  building,
  from,
  to,
  billable,
  q,
  sort,
  dir,
  shown,
  total,
}: {
  buildings: { id: string; name: string }[]
  category: string
  building: string
  from: string
  to: string
  billable: string
  q: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
}) => {
  const t = useTranslations("property.expenses")
  const tCategory = useTranslations("property.expenses.category")

  const filters: FilterDef[] = [
    {
      key: "category",
      label: t("filters.category"),
      value: category,
      allLabel: t("filters.allCategories"),
      options: expenseCategories.map((value) => ({
        value,
        label: tCategory(value),
      })),
    },
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filters.building"),
            value: building,
            allLabel: t("filters.allBuildings"),
            // Buildings grow with the office, not with the product: past a
            // dozen a search field is two keystrokes where a plain list is a
            // scroll (select-menu.tsx's own rule).
            searchable: buildings.length > 8,
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies FilterDef,
        ]
      : []),
    {
      kind: "dateRange",
      label: t("filters.dateRange"),
      fromKey: "from",
      toKey: "to",
      from,
      to,
    },
    {
      key: "billable",
      label: t("filters.billable"),
      value: billable,
      allLabel: t("filters.allBillable"),
      options: [
        { value: "1", label: t("filters.billableYes") },
        { value: "0", label: t("filters.billableNo") },
      ],
    },
  ]

  return (
    <FilterBar
      search={{
        key: "q",
        value: q,
        label: t("searchLabel"),
        placeholder: t("searchPlaceholder"),
      }}
      filters={filters}
      sort={{
        /* ONE LIST OF WHOLE ORDERS (founder item 6b: "wtf is direction
           sort?"). The field name and the direction were two controls the
           reader had to multiply together; each line below is that
           multiplication already worked out. Every one of them writes the SAME
           two params the server has always read, so bookmarks, saved views and
           server predicates are untouched. The ledger opens on the date the
           cost was incurred and now names every OTHER column of the expense row
           too — the amount, the category, the vendor and the billable slice
           that reaches the owner's statement. The building and the unit are
           printed from a lookup the query never orders by, so they are
           deliberately absent rather than offered and ignored. */
        choices: [
          { value: "date", dir: "desc", label: t("sortChoices.dateDesc") },
          { value: "date", dir: "asc", label: t("sortChoices.dateAsc") },
          { value: "amount", dir: "desc", label: t("sortChoices.amountDesc") },
          { value: "amount", dir: "asc", label: t("sortChoices.amountAsc") },
          { value: "category", dir: "asc", label: t("sortChoices.category") },
          { value: "vendor", dir: "asc", label: t("sortChoices.vendorAsc") },
          { value: "vendor", dir: "desc", label: t("sortChoices.vendorDesc") },
          { value: "billable", dir: "desc", label: t("sortChoices.billable") },
        ],
        value: sort,
        dir,
        defaultValue: "date",
        defaultDir: "desc",
      }}
      count={{ shown, total }}
      view={{ listKey: "expenses" }}
    />
  )
}
