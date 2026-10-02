"use client"

import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import {
  FilterBar,
  type FilterDef,
  type SavedFilterView,
} from "@/components/shared/filter-bar"

import { unitStatuses, unitTypes } from "./schema"
import { deleteListView, saveListView } from "./saved-views"

/**
 * The units list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it, and the wiring that makes a saved view persist.
 *
 * Everything it offers is something the SERVER already reads (units/page.tsx):
 * a search over the unit number, the building, the status, the type, and the
 * "vacant over 30 days" narrowing that the dashboard's vacancy queue links into.
 * A control that writes a param the page ignores is exactly how an office learns
 * not to trust the controls, so there is not one here.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 *
 * SAVED VIEWS. The bar knows how to name a query; the persistence is these two
 * server actions over the existing `saved_views` table (see saved-views.ts).
 * `router.refresh()` after a write re-reads the list from the server so the
 * names survive a reload, not just this session.
 *
 * ONE ORDER PER COLUMN (founder item 6). The menu names every column the table
 * can be read down — unit number, floor, status, type, market rent, area — each
 * as a whole phrase, and status and type as ONE choice each because their order
 * is the enum's own sequence and reversing it says nothing anybody asks for.
 *
 * WHERE THIS FILE GOES NEXT: nothing in the wiring below is about units except
 * the descriptors. When the second list adopts the bar, the saved-view half
 * moves to a shared hook and both pages pass only their own filters.
 */
export const UnitsFilterBar = ({
  buildings,
  building,
  status,
  type,
  q,
  over30,
  sort,
  dir,
  shown,
  total,
  views,
}: {
  buildings: { id: string; name: string }[]
  building: string
  status: string
  type: string
  q: string
  over30: boolean
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
  views: SavedFilterView[]
}) => {
  const t = useTranslations("property.units")
  const tStatus = useTranslations("property.units.status")
  const tType = useTranslations("property.units.type")
  const router = useRouter()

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
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies FilterDef,
        ]
      : []),
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      // "Archived" is the last choice (0051): archived units leave every other
      // view, and this is the one way back to them.
      options: [
        ...unitStatuses.map((value) => ({ value, label: tStatus(value) })),
        { value: "archived", label: t("archivedFilter") },
      ],
    },
    {
      key: "type",
      label: t("filterType"),
      value: type,
      allLabel: t("allTypes"),
      options: unitTypes.map((value) => ({ value, label: tType(value) })),
    },
    {
      // It arrives from the dashboard's vacancy queue rather than from a
      // control, and removing it must widen to every vacancy rather than to
      // every unit — which is exactly what the page did before this bar.
      kind: "flag",
      key: "over30",
      label: t("vacantOver30Scope"),
      value: over30,
      clearWith: { status: "vacant" },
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
          { value: "unit", dir: "asc", label: t("sortChoices.unitAsc") },
          { value: "unit", dir: "desc", label: t("sortChoices.unitDesc") },
          { value: "floor", dir: "asc", label: t("sortChoices.floorAsc") },
          { value: "floor", dir: "desc", label: t("sortChoices.floorDesc") },
          { value: "status", dir: "asc", label: t("sortChoices.status") },
          { value: "type", dir: "asc", label: t("sortChoices.type") },
          { value: "rent", dir: "desc", label: t("sortChoices.rentDesc") },
          { value: "rent", dir: "asc", label: t("sortChoices.rentAsc") },
          { value: "area", dir: "desc", label: t("sortChoices.areaDesc") },
          { value: "area", dir: "asc", label: t("sortChoices.areaAsc") },
        ],
        value: sort,
        dir,
        defaultValue: "unit",
        defaultDir: "asc",
      }}
      count={{ shown, total }}
      view={{ listKey: "units" }}
      savedViews={{
        views,
        onSave: async (name, query) => {
          const result = await saveListView("units", name, query)
          if (result.ok) router.refresh()
          return result
        },
        onDelete: async (id) => {
          const result = await deleteListView(id)
          if (result.ok) router.refresh()
          return result
        },
      }}
    />
  )
}
