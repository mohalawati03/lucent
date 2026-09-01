import {
  CircleUserRoundIcon,
  DoorClosedIcon,
  DoorOpenIcon,
  WrenchIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"

import type { UnitStatus } from "./schema"

/**
 * A unit's status, never carried by hue alone (§8.4.1, roughly 8% of this
 * product's mostly-male users have a colour vision deficiency). Each state has a
 * distinct fill, a distinct icon and its own word, so the meaning survives for a
 * reader who cannot separate the colours, and the text sits in the label a
 * screen reader reads.
 *
 * Restraint is the rule (§12): only the attention state, maintenance, carries a
 * warm tone. Occupied, vacant and reserved stay in the neutral greys, occupied
 * filled and vacant an outline, exactly the quiet the floor plan will use.
 */
const CONFIG: Record<
  UnitStatus,
  { variant: "default" | "outline" | "pending" | "overdue"; Icon: typeof DoorOpenIcon }
> = {
  occupied: { variant: "default", Icon: CircleUserRoundIcon },
  vacant: { variant: "outline", Icon: DoorOpenIcon },
  reserved: { variant: "pending", Icon: DoorClosedIcon },
  maintenance: { variant: "overdue", Icon: WrenchIcon },
}

export const UnitStatusBadge = ({
  status,
  label,
}: {
  status: UnitStatus
  label: string
}) => {
  const { variant, Icon } = CONFIG[status]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
