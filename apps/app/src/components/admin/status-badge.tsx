import { Badge } from "@/components/ui/badge"

import type { InvoiceStatus, SubscriptionStatus } from "./data"

/**
 * The subscription and invoice status chips. The four status hues are fixed and
 * never follow a client brand (§6); each badge always carries its own word, so
 * the meaning survives for a reader who cannot separate the colours.
 */

type BadgeVariant = "cleared" | "pending" | "bounced" | "overdue" | "outline"

const SUBSCRIPTION_VARIANT: Record<SubscriptionStatus, BadgeVariant> = {
  active: "cleared",
  trial: "pending",
  past_due: "overdue",
  read_only: "bounced",
  cancelled: "outline",
}

export const StatusBadge = ({
  status,
  label,
}: {
  status: SubscriptionStatus
  label: string
}) => <Badge variant={SUBSCRIPTION_VARIANT[status]}>{label}</Badge>

const INVOICE_VARIANT: Record<InvoiceStatus, BadgeVariant> = {
  draft: "outline",
  sent: "pending",
  paid: "cleared",
  overdue: "overdue",
  void: "outline",
}

export const InvoiceStatusBadge = ({
  status,
  label,
}: {
  status: InvoiceStatus
  label: string
}) => <Badge variant={INVOICE_VARIANT[status]}>{label}</Badge>
