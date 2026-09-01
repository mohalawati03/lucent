"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

/**
 * The owners list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it, replacing the hand-rolled chip row this list wore before.
 *
 * Both filters are built from the share rows the page ALREADY reads to draw the
 * "Buildings held" column: the building menu names only buildings this caller
 * holds a share row for, and the holdings filter counts those same rows. No new
 * query, no new disclosure — and deliberately nothing about the management fee,
 * which is money and is not something a filter should let anyone probe by
 * elimination.
 *
 * The search narrows the owners read itself — the names, the phone, the email.
 * There is still no portal filter: the owners query does not read one, and a
 * control that writes a param the page ignores is exactly how an office learns
 * not to trust the controls.
 *
 * ONE ORDER PER COLUMN (founder item 6). The table draws the name, the portal
 * chip, the buildings held and the management fee, and the menu now names all
 * four in both directions. Each is executed in the page's own in-memory pass
 * beside the read, so nothing here offers an order the server cannot produce.
 *
 * SAVED VIEWS are absent on purpose: the two server actions behind them live in
 * components/property/units/saved-views.ts with a hard-coded allow-list of one
 * list ("units"). Extracting them to a shared module is the fix, and it is
 * written up in the report rather than forked here.
 */
export const OwnersFilterBar = ({
  buildings,
  building,
  holdings,
  q,
  sort,
  dir,
  shown,
  total,
}: {
  /** Buildings the caller's own share rows point at. */
  buildings: { value: string; label: string }[]
  building: string
  holdings: string
  q: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
}) => {
  const t = useTranslations("property.owners")

  const filters: FilterDef[] = [
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filterBuilding"),
            value: building,
            allLabel: t("allBuildings"),
            searchable: buildings.length > 8,
            options: buildings,
          } satisfies FilterDef,
        ]
      : []),
    {
      key: "holdings",
      label: t("filterHoldings"),
      value: holdings,
      allLabel: t("allHoldings"),
      options: [
        { value: "none", label: t("holdingsNone") },
        { value: "one", label: t("holdingsOne") },
        { value: "many", label: t("holdingsMany") },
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
           server predicates are untouched. */
        choices: [
          { value: "name", dir: "asc", label: t("sortChoices.nameAsc") },
          { value: "name", dir: "desc", label: t("sortChoices.nameDesc") },
          {
            value: "buildings",
            dir: "desc",
            label: t("sortChoices.buildingsDesc"),
          },
          {
            value: "buildings",
            dir: "asc",
            label: t("sortChoices.buildingsAsc"),
          },
          { value: "fee", dir: "desc", label: t("sortChoices.feeDesc") },
          { value: "fee", dir: "asc", label: t("sortChoices.feeAsc") },
          { value: "portal", dir: "desc", label: t("sortChoices.portalDesc") },
          { value: "portal", dir: "asc", label: t("sortChoices.portalAsc") },
        ],
        value: sort,
        dir,
        defaultValue: "name",
        defaultDir: "asc",
      }}
      count={{ shown, total }}
      view={{ listKey: "owners" }}
      /* This list counts its rows, so its position is a page number rather than
         a cursor — and a narrowing change starts again at page one. The size
         survives, the same way it does on /units. */
      drop={["page"]}
    />
  )
}
