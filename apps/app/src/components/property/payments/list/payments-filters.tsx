"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

import { paymentMethods } from "../schema"

/**
 * The payments list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it.
 *
 * Everything it offers is something the SERVER already reads (payments/page.tsx):
 * a text search over the payment's OWN columns (receipt number and reference),
 * the method, the building, and a received-date range folded into one control
 * with presets. A control that writes a param the page ignores is exactly how an
 * office learns not to trust the controls, so there is not one here — and the
 * param names are byte-for-byte the ones the page has always read, so a
 * bookmarked filter still opens the same rows.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 *
 * Nothing here filters anything: every change rewrites the query string and the
 * server re-fetches with the new filter and a fresh keyset (§13). `FilterBar`
 * drops both cursors on every change, so the office lands on the first page of
 * the new result rather than in the middle of the old one.
 *
 * SAVED VIEWS are deliberately absent: the store behind them
 * (property/units/saved-views.ts) admits one list today and that file belongs to
 * a finished page. See the report note.
 */
export const PaymentsFilters = ({
  buildings,
  q,
  method,
  building,
  from,
  to,
  sort,
  dir,
  shown,
  total,
}: {
  buildings: { id: string; name: string }[]
  q: string
  method: string
  building: string
  from: string
  to: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  /** What the current filters match. Omitted for a reader who may not see it. */
  total?: number
}) => {
  const t = useTranslations("property.payments")
  const tMethod = useTranslations("property.payments.method")

  const filters: FilterDef[] = [
    {
      key: "method",
      label: t("filters.method"),
      value: method,
      allLabel: t("filters.allMethods"),
      options: paymentMethods.map((value) => ({ value, label: tMethod(value) })),
    },
    {
      kind: "dateRange",
      label: t("filters.dateRange"),
      fromKey: "from",
      toKey: "to",
      from,
      to,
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
  ]

  return (
    <FilterBar
      search={{
        key: "q",
        value: q,
        label: t("filters.search"),
        placeholder: t("filters.searchPlaceholder"),
      }}
      filters={filters}
      sort={{
        /* ONE LIST OF WHOLE ORDERS (founder item 6b: "wtf is direction
           sort?"). The field name and the direction were two controls the
           reader had to multiply together; each line below is that
           multiplication already worked out. Every one of them writes the SAME
           two params the server has always read, so bookmarks, saved views and
           server predicates are untouched. The register opens on the date the
           money arrived and now names every OTHER column of the payment row
           too — the amount, how it was paid, the receipt and the reference.
           The tenant and the unit are joins the query cannot order payments by,
           so they are deliberately absent rather than offered and ignored. */
        choices: [
          { value: "date", dir: "desc", label: t("sortChoices.dateDesc") },
          { value: "date", dir: "asc", label: t("sortChoices.dateAsc") },
          { value: "amount", dir: "desc", label: t("sortChoices.amountDesc") },
          { value: "amount", dir: "asc", label: t("sortChoices.amountAsc") },
          { value: "method", dir: "asc", label: t("sortChoices.method") },
          { value: "receipt", dir: "asc", label: t("sortChoices.receiptAsc") },
          { value: "receipt", dir: "desc", label: t("sortChoices.receiptDesc") },
          { value: "reference", dir: "asc", label: t("sortChoices.reference") },
        ],
        value: sort,
        dir,
        defaultValue: "date",
        defaultDir: "desc",
      }}
      count={{ shown, total }}
      view={{ listKey: "payments" }}
    />
  )
}
