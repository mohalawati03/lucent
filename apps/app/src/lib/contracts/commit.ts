import type { SupabaseClient } from "@supabase/supabase-js"

import { generateSchedule, type GeneratedSchedule } from "./generate"
import { generateShortTermSchedule } from "./short-term"
import type { ScheduleInput } from "./types"

/**
 * Writes a contract's generated ledger, the cheque schedule and the rent-charge
 * schedule, for a contract row that already exists (§8.2, §8.3). The contract
 * server action inserts the contract and holds its id; this regenerates the rows
 * from the same pure engine the client previewed with — the recurring generator
 * or, for an hourly/daily/weekly let, the short-term one (a single upfront
 * charge, no cheques) — so the office gets exactly what it was shown, and hands
 * them to public.insert_contract_schedule (migration 0009), which inserts the
 * whole schedule in ONE transaction under the caller's session. RLS, the cheque
 * numbering uniqueness and the cheque/rent_charge audit all apply as they would
 * to a hand-written insert; the service role is never used (§14 rules 6, 9).
 *
 * Atomic on purpose: a partial schedule (some cheques, no charges, or a charge
 * pointing at a cheque that was rolled back) would leave contracts.balance_baisa,
 * which the trigger maintains from these very rows, reconciling to nothing real.
 * On any failure this throws, and the caller soft-deletes the contract it had
 * created (never a hard delete of financial history, §7). The thrown message
 * carries the Postgres code and text so the caller can tell a duplicate cheque
 * number (the one unique index a schedule can trip) from a server fault.
 *
 * The org is derived from the contract inside the function, not trusted from the
 * argument, so `orgId` is accepted for call-site symmetry but not sent.
 */
export const commitSchedule = async (
  supabase: SupabaseClient,
  { contractId, input }: { orgId: string; contractId: string; input: ScheduleInput }
): Promise<void> => {
  const schedule: GeneratedSchedule =
    input.kind === "short_term"
      ? generateShortTermSchedule({
          startDate: input.startDate,
          rateBaisa: input.rateBaisa,
          frequency: input.frequency,
          count: input.count,
          startTime: input.startTime,
        })
      : generateSchedule({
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

  // A draft with no periods has nothing to write.
  if (schedule.charges.length === 0) return

  // Each charge carries its cheque inline so the function inserts the cheque,
  // captures its id and points the charge at it, honouring the RLS insert order
  // (cheque, then the charge that references its cheque_id). A short-term
  // schedule is the degenerate case: one charge, no cheque.
  const charges = schedule.charges.map((charge) => {
    const cheque =
      charge.chequeIndex === null ? null : schedule.cheques[charge.chequeIndex]
    return {
      due_date: charge.dueDate,
      period_start: charge.periodStart,
      period_end: charge.periodEnd,
      amount_baisa: charge.amountBaisa,
      status: "upcoming",
      cheque: cheque
        ? {
            cheque_number: cheque.chequeNumber,
            bank_name: cheque.bankName,
            account_name: cheque.accountName,
            amount_baisa: cheque.amountBaisa,
            due_date: cheque.dueDate,
          }
        : null,
    }
  })

  const { error } = await supabase.rpc("insert_contract_schedule", {
    p_contract_id: contractId,
    p_charges: charges,
  })

  if (error) {
    throw new Error(`insert_contract_schedule failed [${error.code ?? ""}]: ${error.message}`)
  }
}
