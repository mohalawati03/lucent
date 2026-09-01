import {
  BanIcon,
  CircleCheckIcon,
  ClockIcon,
  TriangleAlertIcon,
} from "lucide-react"

/**
 * The four fixed statuses and the icon each one carries.
 *
 * The icon is not decoration: roughly 8% of men have a colour vision deficiency
 * and this product's readers are mostly men in their fifties, so the meaning has
 * to survive without the hue (§3). Every status on this page is therefore a
 * fill, an icon AND a word, and the shared map is what keeps the badge in a
 * table, the badge in a card and the badge in a swatch from drifting into three
 * different pictures of the same fact.
 *
 * Shared by the server sections and the one client island, so it lives in a
 * plain module with no "use client" and no JSX.
 */
export type ShowcaseStatus = "cleared" | "pending" | "overdue" | "bounced"

export const STATUS_ICONS = {
  cleared: CircleCheckIcon,
  pending: ClockIcon,
  overdue: TriangleAlertIcon,
  bounced: BanIcon,
} as const satisfies Record<ShowcaseStatus, typeof CircleCheckIcon>

export const STATUSES: ShowcaseStatus[] = [
  "cleared",
  "pending",
  "overdue",
  "bounced",
]
