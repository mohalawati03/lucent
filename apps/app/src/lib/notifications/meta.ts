import {
  BanIcon,
  BellIcon,
  CalendarClockIcon,
  CoinsIcon,
  DoorOpenIcon,
  FileBadgeIcon,
  FileClockIcon,
  Grid3x3Icon,
  HourglassIcon,
  IdCardIcon,
  MessageCircleQuestionIcon,
  SignpostIcon,
  TrendingUpIcon,
  WrenchIcon,
} from "lucide-react"

/**
 * What a notification LOOKS like, by type — the one map the Overview's activity
 * timeline and the header's notification centre both read, so a row means the
 * same thing wherever it is shown.
 *
 * ── why an icon and not a face (#10) ───────────────────────────────────────
 *
 * Every other list of people in this product now carries an avatar. A
 * notification is the exception on purpose: public.notifications (0003) has
 * org_id, user_id — the RECIPIENT — and no actor column at all. Every row is
 * raised by a trigger or by the nightly sweep, not by a colleague, so there is
 * no person to show. Inventing one (the recipient's own face on every row, or a
 * generic head) would be a lie about who did it, so the type keeps its icon.
 *
 * ── the colour rule (§8.4.1) ───────────────────────────────────────────────
 *
 * Colour still means something: a bounced cheque is a problem, money arriving is
 * good news, an expiring contract is a nudge on the brand wash, and the
 * operational triggers stay neutral, distinguished by icon rather than by adding
 * more hue. Unknown types fall back to a bell rather than to a blank.
 */
export type NotificationMeta = {
  Icon: typeof BellIcon
  /** The circular plate behind the icon. */
  plate: string
  /** The icon's own ink, measured against that plate. */
  ink: string
}

const META: Record<string, NotificationMeta> = {
  cheque_due: { Icon: CalendarClockIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  cheque_bounced: { Icon: BanIcon, plate: "bg-bounced-surface", ink: "text-bounced" },
  contract_expiring: { Icon: FileClockIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  unit_vacant: { Icon: DoorOpenIcon, plate: "bg-muted", ink: "text-muted-foreground" },
  maintenance_raised: { Icon: WrenchIcon, plate: "bg-muted", ink: "text-muted-foreground" },
  payment_received: { Icon: CoinsIcon, plate: "bg-cleared-surface", ink: "text-cleared" },
  // 0056: a shop's CR, its licence and a permit are nudges like a contract's end.
  cr_expiring: { Icon: IdCardIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  licence_expiring: { Icon: FileBadgeIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  permit_expiring: { Icon: SignpostIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  // 0061/0062: a buyer asking is a nudge to answer; a developer's grid change
  // is operational, told apart by its icon.
  listing_enquiry: { Icon: MessageCircleQuestionIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  availability_changed: { Icon: Grid3x3Icon, plate: "bg-muted", ink: "text-muted-foreground" },
  // 0064: a nudge about the office's own bill, before it changes — the brand wash
  billing_rate_rise: { Icon: TrendingUpIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
  // 0066: the ramp-up ending — the same nudge
  billing_ramp_ending: { Icon: HourglassIcon, plate: "bg-brand-wash", ink: "text-brand-ink" },
}

const FALLBACK: NotificationMeta = {
  Icon: BellIcon,
  plate: "bg-muted",
  ink: "text-muted-foreground",
}

export const notificationMeta = (type: string): NotificationMeta => META[type] ?? FALLBACK
