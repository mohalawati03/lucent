import { ArrowDownIcon, EqualIcon, TriangleAlertIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"

import type { MaintenancePriority } from "./schema"

/**
 * Priority, icon and word together (§8.4.1). Only the attention state, urgent,
 * carries a warm tone (§12); normal and low stay in the neutral greys so the
 * table does not shout at the reader on every row.
 *
 * ── normal and low now weigh the same ────────────────────────────────────────
 * `normal` wore `default` — a filled secondary plate carrying full-strength ink —
 * while `low` wore the outline with muted ink. Two states that both mean "nobody
 * has to do anything about this yet" were drawn at two different weights, and the
 * heavier of the two was the one that appears on most rows, so the quietest fact
 * in the table was also the most filled-in. On a 24-row register that reads as
 * three levels of urgency where the data has one gold chip and a long tail.
 *
 * Both are the outline now. Nothing is lost: priority never rode on the fill —
 * `=` against `↓`, and the word beside it, are what a reader (and a screen
 * reader, and a greyscale printout) has always gone by.
 */
const CONFIG: Record<
  MaintenancePriority,
  { variant: "default" | "outline" | "overdue"; Icon: typeof EqualIcon }
> = {
  urgent: { variant: "overdue", Icon: TriangleAlertIcon },
  normal: { variant: "outline", Icon: EqualIcon },
  low: { variant: "outline", Icon: ArrowDownIcon },
}

export const MaintenancePriorityBadge = ({
  priority,
  label,
}: {
  priority: MaintenancePriority
  label: string
}) => {
  const { variant, Icon } = CONFIG[priority]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
