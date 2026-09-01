"use client"

import { useTranslations } from "next-intl"

import { contractStatuses } from "@/components/property/contracts/schema"
import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

/**
 * The tenants list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it, replacing the hand-rolled chip row this list wore before.
 *
 * Everything it offers is something the SERVER already reads (tenants/page.tsx):
 * a search over the tenant's names, phone and email, the building the tenant's
 * live contract points at, and that contract's own status. A control that
 * writes a param the page ignores is exactly how an office learns not to trust
 * the controls, so there is not one here.
 *
 * ORDERING is one whole phrase per order (founder item 6). The roster opens on
 * the alphabet and also offers the tenant's other own columns — when they were
 * added, their nationality, their phone — each written the way somebody would
 * ask for it out loud rather than as a field name over a bare "Direction". The
 * tenancy, unit and building columns are read from contracts looked up after
 * the page's own query, so they are not orders this list can execute and are
 * deliberately absent.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 *
 * SAVED VIEWS are absent on purpose: the two server actions behind them live in
 * components/property/units/saved-views.ts with a hard-coded allow-list of one
 * list ("units"). Reaching into another page's folder to widen it is not this
 * role's call; extracting them to a shared module is the fix, and it is written
 * up in the report rather than forked here.
 */
export const TenantsFilterBar = ({
  buildings,
  building,
  status,
  q,
  sort,
  dir,
  shown,
  total,
}: {
  buildings: { value: string; label: string }[]
  building: string
  status: string
  q: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
}) => {
  const t = useTranslations("property.tenants")
  const tStatus = useTranslations("property.contractStatus")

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
            // scroll (select-menu.tsx's own rule).
            searchable: buildings.length > 8,
            options: buildings,
          } satisfies FilterDef,
        ]
      : []),
    {
      key: "status",
      label: t("filterContract"),
      value: status,
      allLabel: t("allContracts"),
      options: contractStatuses.map((value) => ({
        value,
        label: tStatus(value),
      })),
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
           server predicates are untouched. The keyset key here is the
           tenant's name and nothing else, so the two directions of that one
           key ARE the whole menu — which is why it used to open on a bare
           "Direction" group with no subject above it. */
        choices: [
          { value: "name", dir: "asc", label: t("sortChoices.nameAsc") },
          { value: "name", dir: "desc", label: t("sortChoices.nameDesc") },
          { value: "added", dir: "desc", label: t("sortChoices.addedDesc") },
          { value: "added", dir: "asc", label: t("sortChoices.addedAsc") },
          {
            value: "nationality",
            dir: "asc",
            label: t("sortChoices.nationalityAsc"),
          },
          {
            value: "nationality",
            dir: "desc",
            label: t("sortChoices.nationalityDesc"),
          },
          { value: "phone", dir: "asc", label: t("sortChoices.phoneAsc") },
          { value: "phone", dir: "desc", label: t("sortChoices.phoneDesc") },
        ],
        value: sort,
        dir,
        /* Named explicitly so the field this page opens on is recognised as
           the default and never written into the URL: the ordinary alphabetical
           view keeps a clean, shareable link. */
        defaultValue: "name",
        defaultDir: "asc",
      }}
      count={{ shown, total }}
      view={{ listKey: "tenants" }}
      /* The keyset cursors ride with the old result set and nothing else does:
         `limit` is this page's PAGE SIZE and survives a filter change, the same
         way the size control on /units does. */
      drop={["after", "before"]}
    />
  )
}
