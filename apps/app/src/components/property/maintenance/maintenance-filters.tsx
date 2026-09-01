"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

import { maintenancePriorities, maintenanceStatuses } from "./schema"

/**
 * The maintenance list's filter bar: the shared `FilterBar` with this page's own
 * dimensions in it — STATUS, PRIORITY and the building.
 *
 * Everything it offers is something the SERVER already reads
 * (maintenance/page.tsx), under the param names the page has always read, so a
 * bookmarked filter still opens the same rows. "Active" is not a status in the
 * database: it resolves server-side to the three statuses the dashboard queue
 * counts (0015), so choosing it opens exactly the counted set and nothing else.
 * The search is honest too: the server reads `q` over the request's title and
 * the unit number. A control that writes a param the page ignores is exactly
 * how an office learns not to trust the controls, so there is not one here.
 *
 * The buildings come from the page's own RLS-scoped read, so this row can never
 * name a building its holder may not see.
 *
 * Nothing here filters anything: every change rewrites the query string and the
 * server re-fetches with the new filter and a fresh keyset (§13). `FilterBar`
 * drops both cursors on every change, so the office lands on the first page of
 * the new result rather than in the middle of the old one.
 */
export const MaintenanceFilters = ({
  buildings,
  status,
  priority,
  building,
  q,
  sort,
  dir,
  shown,
  total,
}: {
  buildings: { id: string; name: string }[]
  status: string
  priority: string
  building: string
  q: string
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
}) => {
  const t = useTranslations("property.maintenance")

  const filters: FilterDef[] = [
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      options: [
        { value: "active", label: t("statusActive") },
        ...maintenanceStatuses.map((value) => ({
          value,
          label: t(`status.${value}`),
        })),
      ],
    },
    {
      key: "priority",
      label: t("filterPriority"),
      value: priority,
      allLabel: t("allPriorities"),
      options: maintenancePriorities.map((value) => ({
        value,
        label: t(`priority.${value}`),
      })),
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
           server predicates are untouched. The list opens on when the request
           was raised and now names every OTHER column of the request row too:
           its priority, its status and its own title. The unit, the tenant and
           the cost are a join, a join and a manager-gated view the query cannot
           order requests by, so they are deliberately absent rather than
           offered and ignored. */
        choices: [
          {
            value: "created",
            dir: "desc",
            label: t("sortChoices.createdDesc"),
          },
          { value: "created", dir: "asc", label: t("sortChoices.createdAsc") },
          {
            value: "priority",
            dir: "desc",
            label: t("sortChoices.priorityDesc"),
          },
          {
            value: "priority",
            dir: "asc",
            label: t("sortChoices.priorityAsc"),
          },
          { value: "status", dir: "asc", label: t("sortChoices.statusAsc") },
          { value: "status", dir: "desc", label: t("sortChoices.statusDesc") },
          { value: "title", dir: "asc", label: t("sortChoices.titleAsc") },
          { value: "title", dir: "desc", label: t("sortChoices.titleDesc") },
        ],
        value: sort,
        dir,
        defaultValue: "created",
        defaultDir: "desc",
      }}
      count={{ shown, total }}
      view={{ listKey: "maintenance" }}
    />
  )
}
