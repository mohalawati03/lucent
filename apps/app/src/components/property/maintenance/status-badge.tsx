import {
  CheckCircle2Icon,
  CircleDotIcon,
  LockIcon,
  UserCheckIcon,
  WrenchIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"

import type { MaintenanceStatus } from "./schema"

/**
 * A maintenance request's status, never carried by hue alone (§8.4.1): each
 * state has a distinct icon and its own word, so the meaning survives for a
 * reader who cannot separate the tones. Restraint is the rule (§12) — the three
 * live states share the quiet amber the tenant portal already uses, resolved
 * reads as cleared, and a closed request settles into a neutral outline.
 */
const CONFIG: Record<
  MaintenanceStatus,
  { variant: "default" | "outline" | "pending" | "cleared"; Icon: typeof WrenchIcon }
> = {
  open: { variant: "pending", Icon: CircleDotIcon },
  assigned: { variant: "pending", Icon: UserCheckIcon },
  in_progress: { variant: "pending", Icon: WrenchIcon },
  /* neutral: a resolved request is finished work, not an open problem. It was
     painting 10 of 24 rows green — the same call /utilities already made for
     paid bills, applied consistently (§2.3). Tick and word still carry it. */
  resolved: { variant: "outline", Icon: CheckCircle2Icon },
  closed: { variant: "outline", Icon: LockIcon },
}

export const MaintenanceStatusBadge = ({
  status,
  label,
}: {
  status: MaintenanceStatus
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
