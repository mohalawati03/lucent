import { z } from "zod"

/**
 * One schema, validated on the client for inline errors and again on the server
 * before anything is written (§14). Error messages are stable codes, not
 * sentences: the form turns each into a translated string, so validation speaks
 * both languages without the schema knowing either.
 *
 * Every field is a plain string because an HTML form only ever submits strings;
 * the server maps an empty string to null. The fee is coerced from its string
 * and defaults to 0, matching the column default.
 */
const emailOrEmpty = (value: string) =>
  value === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)

export const ownerFormSchema = z.object({
  name_en: z.string().trim().min(1, "required").max(200, "tooLong"),
  name_ar: z.string().trim().max(200, "tooLong"),
  phone: z.string().trim().max(50, "tooLong"),
  email: z.string().trim().max(200, "tooLong").refine(emailOrEmpty, "email"),
  civil_id: z.string().trim().max(50, "tooLong"),
  cr_number: z.string().trim().max(50, "tooLong"),
  nationality: z.string().trim().max(80, "tooLong"),
  bank_name: z.string().trim().max(120, "tooLong"),
  bank_account: z.string().trim().max(60, "tooLong"),
  iban: z.string().trim().max(60, "tooLong"),
  management_fee_percent: z.coerce
    .number()
    .min(0, "feeRange")
    .max(100, "feeRange"),
  notes: z.string().trim().max(4000, "tooLong"),
})

export type OwnerFormValues = z.infer<typeof ownerFormSchema>

/** The manager-gated columns (§15): staff may write but never read them back. */
export const OWNER_SENSITIVE_FIELDS = ["civil_id", "bank_account", "iban"] as const

export type OwnerFieldErrors = Partial<Record<keyof OwnerFormValues, string>>

export type OwnerFormState = {
  ok: boolean
  fieldErrors?: OwnerFieldErrors
  formError?: string
  savedId?: string
}
