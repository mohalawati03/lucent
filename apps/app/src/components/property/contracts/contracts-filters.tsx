"use client"

import { useTranslations } from "next-intl"

import { FilterChipRow, type ChipSpec } from "@/components/shared/filter-chips"

import { contractStatuses } from "./schema"

/**
 * The contracts filters, as the visible chip row (phase 6). Server-side
 * filtering is unchanged (§13): a chip only rewrites the query string and the
 * page re-fetches with the new filter and keyset. Changing a filter drops the
 * `after` cursor so the office lands back on the first page of the new result
 * rather than a stale offset into the old one.
 */
export const ContractsFilters = ({
  buildings,
  building,
  status,
}: {
  buildings: { id: string; name: string }[]
  building: string
  status: string
}) => {
  const t = useTranslations("property.contracts")
  const tp = useTranslations("property.contractStatus")

  const chips: ChipSpec[] = [
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      options: contractStatuses.map((value) => ({ value, label: tp(value) })),
    },
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filterBuilding"),
            value: building,
            allLabel: t("allBuildings"),
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies ChipSpec,
        ]
      : []),
  ]

  return <FilterChipRow chips={chips} drop={["after"]} />
}
