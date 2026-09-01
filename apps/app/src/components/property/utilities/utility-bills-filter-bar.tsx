"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

import { billResponsibles, billStatuses, utilityTypes } from "./schema"

/**
 * The utility bills list's filter bar: the shared `FilterBar` with this page's
 * own dimensions in it, replacing the chip row this list wore before.
 *
 * Everything it offers is something the SERVER already reads
 * (utilities/page.tsx) and nothing else: a search over the bill number and the
 * building name, the building, the status, the type and who pays. There is no
 * date range here, because there is no period window on this page — a control
 * that writes a param the page ignores is exactly how an office learns not to
 * trust the controls. A period window is the one filter this list is genuinely
 * missing; see the report.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 *
 * ORDERING is one choice per column of the bill itself (founder item 6) — see
 * the sort block below for what is deliberately absent and why.
 *
 * Server-side filtering is unchanged: each control only rewrites the query
 * string and the page re-fetches. Changing a filter drops the keyset cursor so
 * the results start from the first page rather than mid-list.
 */
export const UtilityBillsFilterBar = ({
  buildings,
  building,
  type,
  status,
  responsible,
  q,
  sort,
  dir,
  shown,
  total,
}: {
  buildings: { id: string; name: string }[]
  building: string
  type: string
  status: string
  responsible: string
  q: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  /** What the current filters match, or undefined if the count could not run. */
  total?: number
}) => {
  const t = useTranslations("property.utilities")
  const tType = useTranslations("property.utilities.type")
  const tStatus = useTranslations("property.utilities.billStatus")
  const tResp = useTranslations("property.utilities.responsible")

  const filters: FilterDef[] = [
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filterBuilding"),
            value: building,
            allLabel: t("allBuildings"),
            // Buildings grow with the office, not with the product: past a
            // dozen a search field is two keystrokes where a plain list is a
            // scroll.
            searchable: buildings.length > 8,
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies FilterDef,
        ]
      : []),
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      options: billStatuses.map((value) => ({ value, label: tStatus(value) })),
    },
    {
      key: "type",
      label: t("filterType"),
      value: type,
      allLabel: t("allTypes"),
      options: utilityTypes.map((value) => ({ value, label: tType(value) })),
    },
    {
      key: "responsible",
      label: t("filterResponsible"),
      value: responsible,
      allLabel: t("allResponsible"),
      options: billResponsibles.map((value) => ({ value, label: tResp(value) })),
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
           server predicates are untouched.

           THIS is the page the founder counted TWO choices on while Buildings
           offered plenty (item 6). It now names every column of the bill the
           table can be read down: the period, the due date, the amount, the
           status and the type. What it still does NOT offer is an order over
           the unit or its building — those arrive through a join the query
           cannot order the bills by — because a control that writes a param the
           page ignores is exactly how an office learns not to trust the
           controls. */
        choices: [
          { value: "period", dir: "desc", label: t("sortChoices.periodDesc") },
          { value: "period", dir: "asc", label: t("sortChoices.periodAsc") },
          { value: "due", dir: "asc", label: t("sortChoices.dueAsc") },
          { value: "due", dir: "desc", label: t("sortChoices.dueDesc") },
          { value: "amount", dir: "desc", label: t("sortChoices.amountDesc") },
          { value: "amount", dir: "asc", label: t("sortChoices.amountAsc") },
          { value: "status", dir: "asc", label: t("sortChoices.status") },
          { value: "type", dir: "asc", label: t("sortChoices.type") },
        ],
        value: sort,
        dir,
        defaultValue: "period",
        defaultDir: "desc",
      }}
      count={{ shown, total }}
      /* The table ⇄ cards switch every other register carries (note 59): the
         list now ships both views, so the control is honest here. */
      view={{ listKey: "utilities" }}
    />
  )
}
