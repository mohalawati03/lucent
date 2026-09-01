import type { badgeVariants } from "@/components/ui/badge"
import type { VariantProps } from "class-variance-authority"

/**
 * The four status tones are fixed and never follow the office's brand (§6, §12),
 * and each badge still carries its own translated label so meaning survives for a
 * reader who cannot separate the hues. These pure maps turn a stored enum into a
 * tone; the page supplies the label from next-intl. Kept out of any component so
 * a server component can pick a variant without pulling client code.
 */

type Variant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>

/** rent_charge_status → tone. paid reads settled, due and part-paid read as
 *  awaiting, overdue reads as a problem, and upcoming/waived stay quiet. */
export const rentChargeVariant = (status: string): Variant => {
  switch (status) {
    case "paid":
      return "cleared"
    case "due":
    case "partially_paid":
      return "pending"
    case "overdue":
      return "overdue"
    default:
      // upcoming, waived
      return "outline"
  }
}

/** utility_bill_status → tone. Paid is NEUTRAL, matching the staff /utilities
 * list: the same bill must not be green to a tenant and colourless to the
 * office, and a settled bill is not a problem either way (§2.3). */
export const utilityBillVariant = (status: string): Variant => {
  switch (status) {
    case "paid":
      return "outline"
    case "disputed":
      return "overdue"
    default:
      // unpaid
      return "pending"
  }
}

/** contract_status → tone, for the header badge on the current tenancy. */
export const contractVariant = (status: string): Variant => {
  switch (status) {
    case "active":
      return "cleared"
    case "expiring":
      return "pending"
    case "terminated":
    case "expired":
      return "overdue"
    default:
      // draft, renewed
      return "outline"
  }
}
