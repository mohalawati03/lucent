"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

/**
 * The buildings list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it, replacing the chip row this list wore before.
 *
 * Everything it offers is something the SERVER already reads (buildings/page.tsx)
 * and nothing else: a search over the building's names and its area, the
 * governorate, the area, and the occupancy state. A control that writes a param
 * the page ignores is exactly how an office learns not to trust the controls,
 * so there is not one here.
 *
 * The governorates and areas are built from the buildings the caller actually
 * read under their own session, so a menu can never name a place its holder may
 * not see. Governorates fold to one key per place (the column is free text) and
 * carry the reader's own label; areas are shown exactly as the office typed
 * them.
 *
 * ONE ORDER PER COLUMN (founder item 6). The table draws five columns and the
 * menu now names all five, in both directions: the building, where it is, whose
 * it is, how many units, how full. Every one is executed in the page's own
 * in-memory pass beside the read, so nothing here offers an order the server
 * cannot produce.
 *
 * No saved views: `saveListView` admits one list today (units), and widening it
 * means editing a file this role does not own — see the report.
 */
export const BuildingsFilterBar = ({
  governorates,
  areas,
  governorate,
  area,
  q,
  occupancy,
  sort,
  dir,
  shown,
  total,
}: {
  /** Distinct governorates present in the caller's own buildings. */
  governorates: { value: string; label: string }[]
  /** Distinct areas present in the caller's own buildings. */
  areas: { value: string; label: string }[]
  governorate: string
  area: string
  q: string
  occupancy: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
}) => {
  const t = useTranslations("property.buildings")

  const filters: FilterDef[] = [
    ...(governorates.length > 1
      ? [
          {
            key: "governorate",
            label: t("filterGovernorate"),
            value: governorate,
            allLabel: t("allGovernorates"),
            options: governorates,
          } satisfies FilterDef,
        ]
      : []),
    ...(areas.length > 1
      ? [
          {
            key: "area",
            label: t("filterArea"),
            value: area,
            allLabel: t("allAreas"),
            // Areas grow with the office, not with the product: past a dozen a
            // search field is two keystrokes where a plain list is a scroll.
            searchable: areas.length > 8,
            options: areas,
          } satisfies FilterDef,
        ]
      : []),
    {
      key: "occupancy",
      label: t("filterOccupancy"),
      value: occupancy,
      allLabel: t("allOccupancy"),
      // Two states, not a scale: the only question an office asks a portfolio
      // list is which buildings still have something to let.
      options: [
        { value: "vacancy", label: t("occupancyHasVacancy") },
        { value: "full", label: t("occupancyFull") },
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
          { value: "location", dir: "asc", label: t("sortChoices.locationAsc") },
          {
            value: "location",
            dir: "desc",
            label: t("sortChoices.locationDesc"),
          },
          { value: "owner", dir: "asc", label: t("sortChoices.ownerAsc") },
          { value: "owner", dir: "desc", label: t("sortChoices.ownerDesc") },
          { value: "units", dir: "desc", label: t("sortChoices.unitsDesc") },
          { value: "units", dir: "asc", label: t("sortChoices.unitsAsc") },
          {
            value: "occupancy",
            dir: "desc",
            label: t("sortChoices.occupancyDesc"),
          },
          {
            value: "occupancy",
            dir: "asc",
            label: t("sortChoices.occupancyAsc"),
          },
        ],
        value: sort,
        dir,
        defaultValue: "name",
        defaultDir: "asc",
      }}
      count={{ shown, total }}
      view={{ listKey: "buildings" }}
      // No keyset cursor on this list (it is a bounded read), so nothing rides
      // with the old result set and nothing needs dropping.
      drop={[]}
    />
  )
}
