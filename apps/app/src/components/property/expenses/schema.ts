import { z } from "zod"

/**
 * The expense form's shape, shared by the client form and the server action (§14
 * rule 5). Money (amount, tax) is entered in OMR and converted to integer baisa
 * by the action with omrToBaisa (§7), never stored as the typed string. building
 * is required; unit is optional (a building-level expense has no unit). org_id
 * comes from the session (§15). The invoice file is handled in the action, not
 * here: a File is not a form value zod validates, it is sniffed and size-capped
 * server-side (§15).
 *
 * An expense is a charge against a landlord's money and the input to the owner
 * statement (§8.6, §8.9), so it is manager+ everywhere (0006), matching §2.
 */

export const expenseCategories = [
  "maintenance",
  "utilities",
  "municipality",
  "insurance",
  "cleaning",
  "security",
  "management_fee",
  "other",
] as const

export type ExpenseCategory = (typeof expenseCategories)[number]

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

/** An OMR money string: blank is allowed only where the caller supplies a default. */
const omrString = (opts: { required?: boolean } = {}) =>
  z
    .string()
    .trim()
    .transform((value) => (value === "" ? (opts.required ? "" : "0") : value))
    .refine(
      (value) => {
        if (value === "") return false
        const cleaned = value.replace(/[,\s]/g, "")
        const n = Number(cleaned)
        return Number.isFinite(n) && n >= 0
      },
      { message: "invalid" }
    )

export const expenseSchema = z.object({
  building_id: z.string().uuid(),
  // Empty select value means a building-level expense. Anything non-empty must be
  // a real uuid; the action then proves it belongs to the org (RLS + parent check).
  unit_id: z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .refine((value) => value === null || z.string().uuid().safeParse(value).success, {
      message: "invalid",
    }),
  category: z.enum(expenseCategories),
  /* Entered in OMR, required. The action rejects a non-number with omrToBaisa. */
  amount_omr: omrString({ required: true }),
  /* Optional tax, also OMR. Blank reads as 0 (the column default). */
  tax_omr: omrString(),
  expense_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "invalid" }),
  vendor: trimmedOptional(200),
  invoice_number: trimmedOptional(100),
  billable_to_owner: z
    .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")])
    .optional()
    .transform((value) => value === "on" || value === "true"),
  notes: trimmedOptional(4000),
})

export type ExpenseInput = z.infer<typeof expenseSchema>
export type ExpenseFieldErrors = Partial<Record<keyof ExpenseInput | "invoice", string>>
