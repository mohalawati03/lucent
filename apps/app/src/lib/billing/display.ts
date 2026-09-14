import type { StatusTone } from "@/components/ui/status-chip"
import type { Locale } from "@/i18n/config"
import { formatMoney } from "@/lib/format"

import { unitRateBaisa, cycleMonths, type BillingCycle } from "./pricing"

/**
 * Presentation helpers for subscription money, layered on lib/format.ts so
 * numerals stay Western even in Arabic and no component re-derives OMR from a
 * float (§5, §7). The pure baisa arithmetic lives in ./pricing; this file only
 * turns a computed baisa figure into the string an invoice or the admin surface
 * shows.
 */

/** A baisa amount as "OMR 156.096", in the reader's locale. */
export const formatSubscriptionMoney = (baisa: number | string, locale: Locale): string =>
  formatMoney(baisa, locale)

/**
 * The per-unit rate a cycle carries, as "OMR 0.650" — the same string for BOTH
 * cycles, because there is one rate and the annual advantage is months 11 and
 * 12 free, not a lower figure. The rate is a per-unit-per-month baisa integer,
 * formatted through the money path.
 */
export const formatUnitRate = (cycle: BillingCycle, locale: Locale): string =>
  formatMoney(unitRateBaisa(cycle), locale)

/**
 * How a line's term reads on the invoice: an annual line bills 12 months upfront,
 * a monthly line one. Returned as a plain count the caller labels through i18n.
 */
export const termMonths = (cycle: BillingCycle): number => cycleMonths(cycle)

/**
 * The StatusChip tone a subscription status wears — the same reading the admin
 * surface gives it (components/admin/status-badge.tsx), stated once here so the
 * owner's subscription page and any future surface cannot drift: active is
 * settled, trial is in flight, past_due needs attention, read_only is the
 * stopped state, cancelled is quiet history. Unknown statuses (a value newer
 * than this build) fall to neutral rather than to a colour that would lie.
 */
export const subscriptionStatusTone = (status: string): StatusTone => {
  switch (status) {
    case "active":
      return "cleared"
    case "trial":
      return "pending"
    case "past_due":
      return "overdue"
    case "read_only":
      return "bounced"
    default:
      return "neutral"
  }
}

/** The tone a subscription-invoice status wears, same contract as above. */
export const invoiceStatusTone = (status: string): StatusTone => {
  switch (status) {
    case "paid":
      return "cleared"
    case "sent":
      return "pending"
    case "overdue":
      return "overdue"
    default:
      // draft, void, and anything newer: history, not a state to act on.
      return "neutral"
  }
}
