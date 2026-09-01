import { CircleDashedIcon, ClockIcon, HouseIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"

/**
 * WHERE THIS PERSON LIVES, as a state rather than a sentence — the tenants
 * list's one status column, built on the same rule as unit-status-badge.tsx: a
 * fill, a glyph and a word, so the meaning survives for a reader who cannot
 * separate the hues (§8.4.1).
 *
 * The three states come straight out of the live contract the list ALREADY
 * reads to fill its unit and building columns; nothing new is queried for them.
 *
 * ONLY PROBLEMS GET COLOUR (§6). A housed tenant is the healthy row and stays
 * in the neutral fill; a tenant with no live contract is not a problem either,
 * only an absence, so it is the quieter outline. The one warm tone belongs to
 * the tenancy that is running out, which is the row the office has to act on
 * this month — and it is the same `pending` tone the contracts list gives that
 * status, so the two pages cannot disagree about what amber means.
 */
export type TenancyState = "housed" | "expiring" | "none"

const CONFIG: Record<
  TenancyState,
  { variant: "default" | "outline" | "pending"; Icon: typeof HouseIcon }
> = {
  housed: { variant: "default", Icon: HouseIcon },
  expiring: { variant: "pending", Icon: ClockIcon },
  none: { variant: "outline", Icon: CircleDashedIcon },
}

export const TenancyBadge = ({
  state,
  label,
}: {
  state: TenancyState
  label: string
}) => {
  const { variant, Icon } = CONFIG[state]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
