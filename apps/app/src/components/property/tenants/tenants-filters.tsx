"use client"

import { useTranslations } from "next-intl"

import { FilterChipRow, type ChipSpec, type ChipTone } from "@/components/shared/filter-chips"

import { contractStatuses, type ContractStatus } from "@/components/property/contracts/schema"

/**
 * The tenants filters, as the same visible chip row every other list wears
 * (phase 6, B4). This is the one the office notices first: a manager holding
 * six buildings opens Tenants to ask "who is in Al Manara", and until now the
 * list answered with everybody, alphabetically.
 *
 * Both chips read facts the page already draws: the housing column is built
 * from each tenant's live contract and that contract's unit and building, and
 * these two chips narrow on exactly those two fields. Nothing about rent,
 * deposit or any other money column is offered — a filter is a read of the
 * field it filters on, and those belong to contracts and payments.
 *
 * A chip only rewrites the query string; the page re-queries under the caller's
 * own session (§13) and the keyset cursor is dropped, because it indexes the
 * previous result set.
 */

/** The same restraint the contract badge keeps: only attention states get a hue. */
const TONE: Partial<Record<ContractStatus, ChipTone>> = {
  active: "cleared",
  expiring: "pending",
  expired: "overdue",
  terminated: "bounced",
}

export const TenantsFilters = ({
  buildings,
  building,
  status,
}: {
  buildings: { value: string; label: string }[]
  building: string
  status: string
}) => {
  const t = useTranslations("property.tenants")
  const tStatus = useTranslations("property.contractStatus")

  const chips: ChipSpec[] = [
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filterBuilding"),
            value: building,
            allLabel: t("allBuildings"),
            options: buildings,
          } satisfies ChipSpec,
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
        tone: TONE[value],
      })),
    },
  ]

  // `limit` rides with the old result set too: it is how "Load more" grew the
  // previous page, and a narrowed list starts again at one page.
  return <FilterChipRow chips={chips} drop={["after", "limit"]} />
}
