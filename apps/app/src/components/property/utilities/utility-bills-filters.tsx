"use client"

import { useTranslations } from "next-intl"

import { FilterChipRow, type ChipSpec, type ChipTone } from "@/components/shared/filter-chips"

import {
  billResponsibles,
  billStatuses,
  utilityTypes,
  type BillStatus,
} from "./schema"

/**
 * The utility bills filters, as the visible chip row (phase 6). Server-side
 * filtering is unchanged (§13): each chip only rewrites the query string and
 * the page re-fetches. Nothing pulls the full bill set into the browser to
 * filter it there. Changing a filter drops any keyset cursor so the results
 * start fresh.
 */

/** An unpaid bill is money owed and a disputed one needs a hand (§6 tones). */
const STATUS_TONE: Partial<Record<BillStatus, ChipTone>> = {
  unpaid: "pending",
  paid: "cleared",
  disputed: "overdue",
}

export const UtilityBillsFilters = ({
  buildings,
  building,
  type,
  status,
  responsible,
}: {
  buildings: { id: string; name: string }[]
  building: string
  type: string
  status: string
  responsible: string
}) => {
  const t = useTranslations("property.utilities")
  const tType = useTranslations("property.utilities.type")
  const tStatus = useTranslations("property.utilities.billStatus")
  const tResp = useTranslations("property.utilities.responsible")

  const chips: ChipSpec[] = [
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
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      options: billStatuses.map((value) => ({
        value,
        label: tStatus(value),
        tone: STATUS_TONE[value],
      })),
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
      options: billResponsibles.map((value) => ({
        value,
        label: tResp(value),
      })),
    },
  ]

  return <FilterChipRow chips={chips} drop={["after"]} />
}
