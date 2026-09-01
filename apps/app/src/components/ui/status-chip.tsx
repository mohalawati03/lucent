import * as React from "react"

import {
  BanIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  ClockIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

/**
 * A status, rendered so that it survives every way of not seeing colour.
 *
 * Badge lets a caller pass any children, which means a caller can forget the
 * icon, and one that did would produce a state carried by hue alone — the one
 * thing §3 forbids. StatusChip removes the choice: the label is a required
 * prop, the icon comes from the tone, and there are no children. If it renders
 * at all, it renders a fill, a glyph and a word.
 *
 * The five tones are the app's fixed semantic set and are never derived from
 * the client's theme (§6): a red-branded office still needs red to mean
 * bounced. `neutral` is the quiet one — not a state anybody must act on — and
 * it is deliberately the outline pill rather than a fifth colour, because the
 * default interface state is near-monochrome.
 *
 * The test to apply to this component is the greyscale test: print it without
 * colour and every chip must still say what it is. It does.
 */
export type StatusTone =
  | "cleared"
  | "pending"
  | "overdue"
  | "bounced"
  | "neutral"

type IconType = typeof CircleCheckIcon

/**
 * One icon per tone, shared so that the same status cannot become three
 * different pictures in a table, a card and a detail page. Domain code that
 * needs a sharper glyph (a cheque that is late rather than merely open) passes
 * `icon`, and keeps the tone's colour and shape.
 */
export const STATUS_TONE_ICONS = {
  cleared: CircleCheckIcon,
  pending: ClockIcon,
  overdue: TriangleAlertIcon,
  bounced: BanIcon,
  neutral: CircleDashedIcon,
} as const satisfies Record<StatusTone, IconType>

export const StatusChip = ({
  status,
  label,
  icon,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "children" | "variant"> & {
  status: StatusTone
  /** Required, and never optional: the word IS the status (§3). */
  label: string
  /** A sharper glyph for a domain state, keeping the tone's colour. */
  icon?: IconType
}) => {
  const Icon = icon ?? STATUS_TONE_ICONS[status]

  return (
    <Badge
      variant={status === "neutral" ? "outline" : status}
      data-status={status}
      className={cn("justify-center", className)}
      {...props}
    >
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
