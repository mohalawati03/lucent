import { z } from "zod"

/**
 * Shared client/server tenant schema (§14). Codes not sentences for the error
 * messages, so the form translates them into either language. Every field is a
 * string because a form submits strings; the server turns "" into null.
 */
const emailOrEmpty = (value: string) =>
  value === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)

export const tenantFormSchema = z.object({
  name_en: z.string().trim().min(1, "required").max(200, "tooLong"),
  name_ar: z.string().trim().max(200, "tooLong"),
  phone: z.string().trim().max(50, "tooLong"),
  email: z.string().trim().max(200, "tooLong").refine(emailOrEmpty, "email"),
  civil_id: z.string().trim().max(50, "tooLong"),
  passport_number: z.string().trim().max(50, "tooLong"),
  nationality: z.string().trim().max(80, "tooLong"),
  employer: z.string().trim().max(200, "tooLong"),
  employer_phone: z.string().trim().max(50, "tooLong"),
  emergency_contact_name: z.string().trim().max(200, "tooLong"),
  emergency_contact_phone: z.string().trim().max(50, "tooLong"),
  // A company tenant's commercial registration (0056). Lucent alerts at 60 and
  // 30 days before it expires while the company holds a live lease.
  cr_number: z.string().trim().max(40, "tooLong").optional().default(""),
  cr_expiry_date: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "invalid"),
  notes: z.string().trim().max(4000, "tooLong"),
})

export type TenantFormValues = z.infer<typeof tenantFormSchema>

/** The manager-gated columns (§15): staff may write but never read them back. */
export const TENANT_SENSITIVE_FIELDS = ["civil_id", "passport_number"] as const

export type TenantFieldErrors = Partial<Record<keyof TenantFormValues, string>>

export type TenantFormState = {
  ok: boolean
  fieldErrors?: TenantFieldErrors
  formError?: string
  savedId?: string
}
