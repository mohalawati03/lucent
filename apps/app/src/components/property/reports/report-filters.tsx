"use client"

import { useTranslations } from "next-intl"

import { FilterChipRow, type ChipSpec, type ChipTone } from "@/components/shared/filter-chips"
import type { ReportFilterSpec } from "@/lib/reports/definitions"

/**
 * The report filter bar (§8.9), now the same chip row every list wears (phase
 * 6): only the controls a report actually takes, driven by its
 * ReportFilterSpec, so the rent roll shows a building chip while the cheque
 * register adds a status chip and a due-date chip. Every change only rewrites
 * the query string; the server re-fetches and re-projects, so nothing is
 * filtered in the browser and the PDF/Excel links pick up the same params.
 *
 * A report is a fixed projection, so there is no keyset cursor to drop here.
 */

const CHEQUE_STATUSES: { value: string; tone?: ChipTone }[] = [
  { value: "pending", tone: "pending" },
  { value: "deposited", tone: "pending" },
  { value: "cleared", tone: "cleared" },
  { value: "bounced", tone: "bounced" },
  { value: "replaced" },
  { value: "returned", tone: "bounced" },
  { value: "cancelled" },
]

export const ReportFilters = ({
  spec,
  buildings,
  building,
  from,
  to,
  status,
}: {
  spec: ReportFilterSpec
  buildings: { id: string; name: string }[]
  building: string
  from: string
  to: string
  status: string
}) => {
  const t = useTranslations("property.reports")

  const chips: ChipSpec[] = [
    ...(spec.building && buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filters.building"),
            value: building,
            allLabel: t("filters.allBuildings"),
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies ChipSpec,
        ]
      : []),
    ...(spec.status
      ? [
          {
            key: "status",
            label: t("filters.status"),
            value: status,
            allLabel: t("filters.allStatuses"),
            options: CHEQUE_STATUSES.map((s) => ({
              value: s.value,
              label: t(`chequeStatus.${s.value}`),
              tone: s.tone,
            })),
          } satisfies ChipSpec,
        ]
      : []),
    ...(spec.period || spec.dateRange
      ? [
          {
            kind: "dateRange",
            label: t("filters.dateRange"),
            fromKey: "from",
            toKey: "to",
            from,
            to,
          } satisfies ChipSpec,
        ]
      : []),
  ]

  return <FilterChipRow chips={chips} drop={[]} />
}
