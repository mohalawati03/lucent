import { generateSchedule, type GeneratedSchedule } from "./generate"
import { generateShortTermSchedule, type ShortTermSchedule } from "./short-term"
import type { ScheduleInput } from "./types"

/**
 * The "this generates 12 rent charges and 4 cheques, first due 1 Sep" preview
 * (§8.2, §8.3), computed on the client as the office fills the form. It is the
 * exact same pure engine the server runs on commit — the recurring generator or
 * the short-term one, chosen by the input's kind — so the figures shown are the
 * figures written; the server regenerates and never trusts these for storage
 * (§14). Pure and client-safe: no server imports, no I/O.
 *
 * Returns null when the term or rent is not yet valid enough to lay out a
 * schedule, so the caller can render its empty state without a try/catch.
 */
export const previewSchedule = (
  input: ScheduleInput
): GeneratedSchedule | ShortTermSchedule | null => {
  try {
    if (input.kind === "short_term") {
      return generateShortTermSchedule({
        startDate: input.startDate,
        rateBaisa: input.rateBaisa,
        frequency: input.frequency,
        count: input.count,
        startTime: input.startTime,
      })
    }
    return generateSchedule({
      startDate: input.startDate,
      endDate: input.endDate,
      rentBaisa: input.rentBaisa,
      frequency: input.paymentFrequency,
      cheque: input.chequePlan
        ? {
            bankName: input.chequePlan.bankName,
            accountName: input.chequePlan.accountName,
            firstChequeNumber: input.chequePlan.firstChequeNumber,
          }
        : null,
    })
  } catch {
    return null
  }
}
