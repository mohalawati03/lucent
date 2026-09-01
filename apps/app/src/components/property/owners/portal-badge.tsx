import { CircleDashedIcon, KeyRoundIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"

/**
 * HAS THIS LANDLORD SIGNED IN YET — the owners list's one status column, built
 * on the same rule as unit-status-badge.tsx: a fill, a glyph and a word, so the
 * meaning survives for a reader who cannot separate the hues (§8.4.1).
 *
 * It reads `owners.portal_user_id`, which 0006 keeps on the client's select
 * grant for precisely this question while withholding it from every write list
 * (accept_invitation() is its only writer). Nothing is disclosed by the chip
 * beyond the fact that the column is set.
 *
 * NEITHER STATE IS A PROBLEM, so neither gets a hue (§6). Plenty of offices
 * manage buildings they own themselves and will never invite anybody; an owner
 * without portal access is an absence, not a fault. The two states are the
 * app's two colourless badges — the neutral fill and the quieter outline —
 * separated by their icon and their word.
 */
export const OwnerPortalBadge = ({
  active,
  label,
}: {
  active: boolean
  label: string
}) => {
  const Icon = active ? KeyRoundIcon : CircleDashedIcon
  return (
    <Badge variant={active ? "default" : "outline"}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
