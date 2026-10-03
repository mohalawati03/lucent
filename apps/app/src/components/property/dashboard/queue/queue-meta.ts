import {
  BanIcon,
  ClockAlertIcon,
  DoorOpenIcon,
  FileClockIcon,
  HourglassIcon,
  LandmarkIcon,
  TrendingUpIcon,
  WrenchIcon,
} from "lucide-react"

import type { QueueKey } from "@/lib/dashboard"

type IconType = typeof BanIcon
export type QueueTone = "bounced" | "overdue" | "pending" | "brand" | "neutral"

/**
 * The presentation of each task-queue row (§8.1 Band 2). The data layer supplies
 * the count, the money total and the destination href already in urgency order
 * (queue.ts), so this map only carries what stays in the UI: the icon, the tone,
 * and the message key for the plain-language problem and its verb.
 *
 * Every row type carries its own icon AND its own tint so the queue scans at a
 * glance — cheques ready to deposit and contracts expiring used to share one
 * icon and one grey. Colour still means something (§8.4.1): bounced and overdue
 * keep their fixed problem tones, a cheque waiting to be banked is `pending` (its
 * own status in the cheque domain, and a quiet tosca in the redesign's palette:
 * it used to read `cleared`, which now means SETTLED and is therefore
 * colourless, and a row that still needs a human is not settled), an expiring contract is an act-soon nudge on the brand wash, and the
 * operational rows (maintenance, vacancy) stay neutral — distinguished by icon,
 * not by adding more colour. `msg` is the camelCase key under
 * property.dashboard.queue.{item,verb}; the data layer's keys are snake_case, so
 * this is also the one place the two spellings meet.
 */
export type QueueMeta = {
  Icon: IconType
  tone: QueueTone
  msg: string
}

export const QUEUE_META: Record<QueueKey, QueueMeta> = {
  bounced_cheques: { Icon: BanIcon, tone: "bounced", msg: "bouncedCheques" },
  overdue_rent: { Icon: ClockAlertIcon, tone: "overdue", msg: "overdueRent" },
  ready_to_deposit: { Icon: LandmarkIcon, tone: "pending", msg: "readyToDeposit" },
  contracts_expiring: { Icon: FileClockIcon, tone: "brand", msg: "expiringContracts" },
  maintenance_open: { Icon: WrenchIcon, tone: "neutral", msg: "maintenanceOpen" },
  units_vacant: { Icon: DoorOpenIcon, tone: "neutral", msg: "vacantUnits" },
  // 0064: a nudge about the owner's own bill, on the brand wash like a contract
  // about to expire — act before the 1st, nothing is lost yet
  rate_rise: { Icon: TrendingUpIcon, tone: "brand", msg: "rateRise" },
  // 0066: the ramp-up offer is ending — the same nudge, before the bill changes
  ramp_ending: { Icon: HourglassIcon, tone: "brand", msg: "rampEnding" },
}

/**
 * The values a row's message reads: its count, and any extra a row carries —
 * the rate warning's date, formatted here so every surface shows it alike.
 */
export const queueMessageValues = (
  row: { count: number; params?: Record<string, string> },
  formatDay: (iso: string) => string,
  formatAmount: (baisa: number) => string = (baisa) => String(baisa)
): Record<string, string | number> => ({
  count: row.count,
  n: String(row.count),
  ...row.params,
  ...(row.params?.date ? { date: formatDay(row.params.date) } : {}),
  ...(row.params?.afterBaisa ? { after: formatAmount(Number(row.params.afterBaisa)) } : {}),
  ...(row.params?.nowBaisa ? { now: formatAmount(Number(row.params.nowBaisa)) } : {}),
})
