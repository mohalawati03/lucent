import {
  BanIcon,
  CalendarClockIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  ClockAlertIcon,
  FileClockIcon,
  FilePenLineIcon,
  RefreshCwIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"

import type { ContractStatus } from "./schema"

type Tone = "default" | "outline" | "cleared" | "pending" | "bounced" | "overdue"
type IconType = typeof CircleCheckIcon

/**
 * A contract's lifecycle state, never carried by hue alone (§8.4.1, §12): each
 * state has its own icon and word beside the fill, so the meaning survives for a
 * reader who cannot separate the colours and for a screen reader. Restraint is
 * the rule: only the states that need a person to act, expiring and expired,
 * carry a warm tone; a healthy contract stays quiet.
 */
const CONTRACT: Record<ContractStatus, { tone: Tone; Icon: IconType }> = {
  draft: { tone: "outline", Icon: FilePenLineIcon },
  /* neutral, not green: an active contract is the NORMAL state, not an
     achievement, and §2.3 gives colour only to what needs a person to act.
     Under ?status=active — the office's working view — the green painted all
     50 rows, which is the "busy, colourful" table the redesign exists to end.
     The tick and the word still say "active". */
  active: { tone: "outline", Icon: CircleCheckIcon },
  expiring: { tone: "pending", Icon: CalendarClockIcon },
  expired: { tone: "overdue", Icon: ClockAlertIcon },
  /* terminated is history, not an alarm: the red tone belongs to a bounced
     cheque, not to a contract that ended months ago by agreement. */
  terminated: { tone: "outline", Icon: BanIcon },
  renewed: { tone: "outline", Icon: RefreshCwIcon },
}

export const ContractStatusBadge = ({
  status,
  label,
}: {
  status: ContractStatus
  label: string
}) => {
  const config = CONTRACT[status] ?? CONTRACT.draft
  const { tone, Icon } = config
  return (
    <Badge variant={tone}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}

/** Rent-charge status tone, matching the unit page's ledger (§8.4.2). */
export const RENT_TONE: Record<string, Tone> = {
  upcoming: "outline",
  due: "pending",
  partially_paid: "pending",
  paid: "cleared",
  overdue: "overdue",
  waived: "outline",
}

const RENT_ICON: Record<string, IconType> = {
  upcoming: CircleDashedIcon,
  due: CalendarClockIcon,
  partially_paid: FileClockIcon,
  paid: CircleCheckIcon,
  overdue: ClockAlertIcon,
  waived: BanIcon,
}

export const RentStatusBadge = ({
  status,
  label,
}: {
  status: string
  label: string
}) => {
  const Icon = RENT_ICON[status] ?? CircleDashedIcon
  return (
    <Badge variant={RENT_TONE[status] ?? "outline"}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}

/** Cheque status tone, matching the unit page (§8.4.2); the cheque UI is step 4. */
/* Settled is not a problem (§2.3). "cleared" was painting every settled
   cheque green — 481 of 717, and all 50 rows of the default page — turning the
   register into a field of colour. The tick and the word still say cleared;
   only the fill goes quiet, so the eye lands on the bounced and overdue rows
   that actually need the office. Same call /utilities made for paid bills. */
export const CHEQUE_TONE: Record<string, Tone> = {
  pending: "pending",
  deposited: "pending",
  cleared: "outline",
  bounced: "bounced",
  replaced: "outline",
  returned: "overdue",
  cancelled: "outline",
}

const CHEQUE_ICON: Record<string, IconType> = {
  pending: CircleDashedIcon,
  deposited: CalendarClockIcon,
  cleared: CircleCheckIcon,
  bounced: BanIcon,
  replaced: RefreshCwIcon,
  returned: ClockAlertIcon,
  cancelled: BanIcon,
}

export const ChequeStatusBadge = ({
  status,
  label,
}: {
  status: string
  label: string
}) => {
  const Icon = CHEQUE_ICON[status] ?? CircleDashedIcon
  return (
    <Badge variant={CHEQUE_TONE[status] ?? "outline"}>
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
