"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

import { contractStatuses } from "./schema"

/**
 * The contracts list's filter bar: the shared `FilterBar` carrying exactly the
 * dimensions this page's SERVER already reads (contracts/page.tsx) — status,
 * building, the dashboard's "expiring within 30 days" narrowing and its
 * "overdue rent" narrowing — plus the orders the query executes.
 *
 * A control that writes a param the page ignores is how an office learns to
 * distrust the controls, so there is not one here. The search field is honest:
 * the server reads `q` over the contract number, the tenant's names and the
 * unit number.
 *
 * ── the orders (founder item 6) ──────────────────────────────────────────────
 * One choice per column of the contract ROW: when it ends, when it started, its
 * status, its number, its rent and its balance. The unit and the tenant are
 * joins the query cannot order the contracts by, so they are absent. RENT and
 * BALANCE are the financial columns (§2): they appear only for the reader who
 * can already see those columns, and the server refuses them to anyone else, so
 * the menu and the page agree about who may rank money.
 *
 * ── the two flags ────────────────────────────────────────────────────────────
 * `expiring` and `overdue` arrive from the dashboard's queue rows rather than
 * from a control, so they are `kind: "flag"` with no control in the bar: their
 * only affordance is the removable chip that states them. That replaces the two
 * bespoke "scope" banners this page used to draw above the toolbar, which said
 * the same thing in a shape nothing else in the app used.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 */
export const ContractsFilterBar = ({
  buildings,
  building,
  status,
  expiring,
  overdue,
  q,
  sort,
  dir,
  showFinancial,
  shown,
  total,
}: {
  buildings: { id: string; name: string }[]
  building: string
  status: string
  expiring: boolean
  overdue: boolean
  q: string
  sort: string
  dir: "asc" | "desc"
  /** Manager and up: the reader who sees the rent and balance columns, and is
   *  therefore the only one offered an order over them. */
  showFinancial: boolean
  shown: number
  total: number
}) => {
  const t = useTranslations("property.contracts")
  const tStatus = useTranslations("property.contractStatus")

  const filters: FilterDef[] = [
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      options: contractStatuses.map((value) => ({ value, label: tStatus(value) })),
    },
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filterBuilding"),
            value: building,
            allLabel: t("allBuildings"),
            // Buildings grow with the office, not with the product: past a
            // dozen a search field is two keystrokes where a plain list is a
            // scroll (select-menu.tsx's own rule).
            searchable: buildings.length > 8,
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies FilterDef,
        ]
      : []),
    {
      kind: "flag",
      key: "expiring",
      on: "soon",
      label: t("expiringSoonScope"),
      value: expiring,
    },
    {
      kind: "flag",
      key: "overdue",
      label: t("overdueScope"),
      value: overdue,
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
           server predicates are untouched. The register opens on its end date,
           which is the question the office asks most — "what is running out
           next" — and the rest of the contract's own columns follow it. */
        choices: [
          { value: "end", dir: "asc", label: t("sortChoices.endAsc") },
          { value: "end", dir: "desc", label: t("sortChoices.endDesc") },
          { value: "start", dir: "desc", label: t("sortChoices.startDesc") },
          { value: "start", dir: "asc", label: t("sortChoices.startAsc") },
          { value: "status", dir: "asc", label: t("sortChoices.status") },
          { value: "number", dir: "asc", label: t("sortChoices.number") },
          ...(showFinancial
            ? ([
                { value: "rent", dir: "desc", label: t("sortChoices.rentDesc") },
                { value: "rent", dir: "asc", label: t("sortChoices.rentAsc") },
                {
                  value: "balance",
                  dir: "desc",
                  label: t("sortChoices.balanceDesc"),
                },
                {
                  value: "balance",
                  dir: "asc",
                  label: t("sortChoices.balanceAsc"),
                },
              ] as const)
            : []),
        ],
        value: sort,
        dir,
        defaultValue: "end",
        defaultDir: "asc",
      }}
      count={{ shown, total }}
      view={{ listKey: "contracts" }}
    />
  )
}
