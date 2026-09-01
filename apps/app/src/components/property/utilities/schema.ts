import { z } from "zod"

/**
 * The utility-bill FORM's shape, shared by the client form and the server action
 * (§14 rule 5). Omani utility providers expose no APIs, so every bill is manual
 * office entry (§8.7). Money (amount, tax) is typed in OMR and converted to
 * integer baisa by the action with omrToBaisa (§7); it is never stored as the
 * typed string. Meter readings are OPTIONAL and purely informational: the
 * consumption they imply is shown to the office, but the amount is always the
 * figure the office types from the paper bill, never a computed number.
 *
 * The enums mirror the database (0003) and are declared here so the utilities UI
 * compiles independently; the values are fixed by the enum so they cannot drift.
 */

export const utilityTypes = ["electricity", "water", "gas", "internet", "other"] as const
export const billStatuses = ["unpaid", "paid", "disputed"] as const
export const billResponsibles = ["tenant", "owner"] as const

export type UtilityType = (typeof utilityTypes)[number]
export type BillStatus = (typeof billStatuses)[number]
export type BillResponsible = (typeof billResponsibles)[number]

const DATE = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "invalid" })

const optionalDate = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional()
  .refine((value) => value == null || /^\d{4}-\d{2}-\d{2}$/.test(value), {
    message: "invalid",
  })

/** Amount typed in OMR: required, a finite number ≥ 0 (a disputed or estimated
 *  bill may read 0). The action converts to baisa; a non-number is refused here
 *  with a friendly error rather than at the column CHECK. */
const omrRequired = z
  .string()
  .trim()
  .min(1, { message: "invalid" })
  .refine((value) => {
    const n = Number(value.replace(/[,\s]/g, ""))
    return Number.isFinite(n) && n >= 0
  }, { message: "invalid" })

/** Tax typed in OMR: optional, blank reads as 0 (the column default). */
const omrOptional = z
  .string()
  .trim()
  .transform((value) => (value === "" ? "0" : value))
  .refine((value) => {
    const n = Number(value.replace(/[,\s]/g, ""))
    return Number.isFinite(n) && n >= 0
  }, { message: "invalid" })

/** A meter reading: optional numeric(12,2) ≥ 0. Blank → null. */
const optionalReading = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional()
  .refine(
    (value) => {
      if (value == null) return true
      const n = Number(value)
      return Number.isFinite(n) && n >= 0
    },
    { message: "invalid" }
  )
  .transform((value) => (value == null ? null : Number(value)))

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: "tooLong" })
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

/**
 * A utility bill as the office types it from the paper bill. period_end must be
 * strictly after period_start (the column CHECK); it is enforced here so the
 * office sees a friendly field error rather than a raw database refusal.
 */
export const utilityBillSchema = z
  .object({
    unit_id: z.string().uuid({ message: "invalid" }),
    type: z.enum(utilityTypes),
    period_start: DATE,
    period_end: DATE,
    previous_reading: optionalReading,
    current_reading: optionalReading,
    amount_omr: omrRequired,
    tax_omr: omrOptional,
    due_date: optionalDate,
    status: z.enum(billStatuses),
    responsible: z.enum(billResponsibles),
    bill_number: trimmedOptional(80),
    notes: trimmedOptional(2000),
  })
  .superRefine((val, ctx) => {
    if (val.period_end <= val.period_start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "invalid",
        path: ["period_end"],
      })
    }
  })

export type UtilityBillInput = z.infer<typeof utilityBillSchema>
export type UtilityBillFieldErrors = Partial<
  Record<keyof z.input<typeof utilityBillSchema>, string>
>

export type UtilityBillFormState = {
  ok: boolean
  id?: string
  message?: "invalid" | "readOnly" | "server"
  fieldErrors?: UtilityBillFieldErrors
}
