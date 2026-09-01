import { z } from "zod"

/**
 * The record-payment FORM's shape, shared by the client form and the server
 * action (§14 rule 5). This is the presentation-layer schema: money is entered as
 * OMR text and the action converts it to integer baisa (§7) before calling the
 * money engine's race-safe RPC (public.record_payment, migration 0014, another
 * agent's engine, §17).
 *
 * The method union is the payment_method enum from 0003 (§8.5). It is declared
 * here rather than imported so the payments UI compiles independently of the
 * engine module's own evolving surface; the values are fixed by the database enum,
 * so the two cannot drift.
 */

export const paymentMethods = ["cash", "cheque", "bank_transfer", "card", "online"] as const

export type PaymentMethod = (typeof paymentMethods)[number]

/** Methods where a reference is offered. Bank transfer is a first-class method
 *  with a reference field (§8.5); card and online carry an authorisation or
 *  gateway reference. Cash never does; a cheque is recorded through the cheque
 *  module, so its reference is not solicited here. */
export const methodsWithReference: readonly PaymentMethod[] = [
  "bank_transfer",
  "card",
  "online",
]

const DATE = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "invalid" })

const omrRequired = z
  .string()
  .trim()
  // "required" reads "Enter an amount." — the empty case gets its own message
  // now that the browser's native bubble no longer intercepts it (phase 5, B).
  .min(1, { message: "required" })
  .refine((value) => {
    const n = Number(value.replace(/[,\s]/g, ""))
    return Number.isFinite(n) && n > 0
  }, { message: "invalid" })

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: "tooLong" })
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

const optionalUuid = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional()
  .refine(
    (value) =>
      value == null ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    { message: "invalid" }
  )

/**
 * A recorded payment as the office types it. amount_omr > 0 is refused here with
 * a friendly error rather than at the engine's CHECK. rent_charge_id is optional:
 * a named charge is settled first, and the engine allocates oldest-first when it
 * is blank. The reference carries a bank-transfer or card reference (§8.5).
 */
export const paymentSchema = z.object({
  // The only way contract_id fails from the form is the placeholder left
  // chosen, so the code reads as "choose a contract" rather than "invalid".
  contract_id: z.string().uuid({ message: "contractRequired" }),
  rent_charge_id: optionalUuid,
  method: z.enum(paymentMethods),
  amount_omr: omrRequired,
  reference: trimmedOptional(200),
  received_at: DATE,
  notes: trimmedOptional(2000),
})

export type PaymentFieldErrors = Partial<
  Record<keyof z.input<typeof paymentSchema>, string>
>

export type PaymentFormState = {
  ok: boolean
  /** The trigger-assigned receipt number, shown on success (§8.5, §14 rule 10). */
  receiptNumber?: string
  id?: string
  message?: "invalid" | "readOnly" | "server" | "overpaid" | "notEligible"
  fieldErrors?: PaymentFieldErrors
}
