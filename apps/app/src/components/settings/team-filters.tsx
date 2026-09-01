"use client"

import { useTranslations } from "next-intl"

import { FilterChipRow, type ChipSpec } from "@/components/shared/filter-chips"

/**
 * The team filters, as the same visible chip row every list wears (phase 6,
 * B4). The roster and the organisation chart were the two surfaces in the
 * product with neither a filter nor a sort: an office of thirty people looking
 * for "the staff on maintenance duty who have not signed in" read all thirty.
 *
 * Every chip narrows fields the page already reads and already prints: the
 * role rung (user_product_roles, manager-readable) and the active flag on the
 * colleague row. Nothing new is queried and nothing new is disclosed — and
 * this page is manager+ to begin with, so no staff session is ever offered
 * any of it.
 */

export const TeamFilters = ({
  role,
  status,
}: {
  role: string
  status: string
}) => {
  const t = useTranslations("property.settings.team")

  const chips: ChipSpec[] = [
    {
      key: "role",
      label: t("role"),
      value: role,
      allLabel: t("allRoles"),
      options: [
        { value: "owner", label: t("roles.owner") },
        { value: "manager", label: t("roles.manager") },
        { value: "staff", label: t("roles.staff") },
        // The chart already draws these people as "no role yet"; the chip is
        // how a manager finds them without scrolling to the bottom of it.
        { value: "none", label: t("noRole") },
      ],
    },
    {
      key: "status",
      label: t("filterStatus"),
      value: status,
      allLabel: t("allStatuses"),
      options: [
        { value: "active", label: t("statusActive") },
        { value: "inactive", label: t("inactive") },
      ],
    },
  ]

  // Nothing on this page is paged, so no cursor rides with the old result set.
  return <FilterChipRow chips={chips} drop={[]} />
}
