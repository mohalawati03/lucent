import type { PaymentFrequency } from "./generate"
import type { ShortTermFrequency } from "./short-term"

/**
 * The form-facing generator input, all money already in baisa (§7). It mirrors
 * the `ScheduleInput` the contract form declares beside itself, so the client
 * preview and the server commit read one shape; the engines (generate.ts for
 * recurring terms, short-term.ts for hourly/daily/weekly lets) speak their own
 * internal vocabulary that preview.ts and commit.ts map on.
 *
 * Recurring: `rentBaisa` is the MONTHLY rent (seed semantics): a period bills
 * rentBaisa x months-in-period, so nothing downstream may assume it already
 * matches the frequency. `chequePlan` is null when the tenant pays by transfer,
 * in which case only rent_charges are generated.
 *
 * Short-term: `rateBaisa` is the rate PER PERIOD (per hour/day/week) and the
 * let posts ONE upfront charge of rateBaisa x count. Short lets are paid
 * upfront, so they never carry a cheque plan.
 */
export type ChequePlan = {
  bankName: string | null
  accountName: string | null
  /** The first cheque number in the book; later periods take the next number. */
  firstChequeNumber: string
}

export type RecurringScheduleInput = {
  kind: "recurring"
  startDate: string
  endDate: string
  rentBaisa: number
  paymentFrequency: PaymentFrequency
  chequePlan: ChequePlan | null
}

export type ShortTermScheduleInput = {
  kind: "short_term"
  startDate: string
  rateBaisa: number
  frequency: ShortTermFrequency
  count: number
  /** Hourly only: check-in time "HH:MM". */
  startTime: string | null
}

export type ScheduleInput = RecurringScheduleInput | ShortTermScheduleInput
