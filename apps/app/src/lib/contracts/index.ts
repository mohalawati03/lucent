/**
 * Step 3's schedule generator (§8.2, §8.3): the pure engine, the client preview,
 * and the atomic server commit. The contract form imports previewSchedule and
 * the generator types from here; the contract server action imports commitSchedule
 * to write a created contract's ledger. The engine itself stays in ./generate for
 * anything that needs the rows directly.
 */

export { previewSchedule } from "./preview"
export { commitSchedule } from "./commit"
export {
  generateSchedule,
  chequeNumberAt,
  rentStartDate,
  MONTHS_PER_PERIOD,
  type PaymentFrequency,
  type GenerateInput,
  type GeneratedSchedule,
  type GeneratedCharge,
  type GeneratedCheque,
  type ChequeOptions,
} from "./generate"
export {
  generateShortTermSchedule,
  isShortTermFrequency,
  SHORT_TERM_FREQUENCIES,
  type ShortTermFrequency,
  type ShortTermInput,
  type ShortTermSchedule,
} from "./short-term"
export type {
  ScheduleInput,
  RecurringScheduleInput,
  ShortTermScheduleInput,
  ChequePlan,
} from "./types"
