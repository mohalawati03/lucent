import { z } from "zod"

import type { PaymentFrequency, ShortTermFrequency } from "@/lib/contracts"
import { isShortTermFrequency } from "@/lib/contracts"

/**
 * The contract form's shape, shared by the client form and the server actions
 * (§14 rule 5). Money is entered in OMR and converted to integer baisa by the
 * action with omrToBaisa (§7), never stored as the typed string. org_id, the
 * trigger-assigned contract_number (§14 rule 10) and the trigger-maintained
 * balance_baisa are never written from here (0006).
 *
 * The schedule math and the atomic commit live in the generator (`@/lib/contracts`);
 * this layer owns the form, the lifecycle actions and, for badges and the list
 * filter, the FULL lifecycle status set (the generator only knows the two a
 * contract may be created as).
 */

export type { PaymentFrequency, ShortTermFrequency }

export const paymentFrequencies = [
  "monthly",
  "quarterly",
  "semi_annual",
  "annual",
] as const satisfies readonly PaymentFrequency[]

/** Short-stay terms (#9): paid upfront in one exact charge, never by cheque. */
export const shortTermFrequencies = [
  "hourly",
  "daily",
  "weekly",
] as const satisfies readonly ShortTermFrequency[]

export const allFrequencies = [
  ...paymentFrequencies,
  ...shortTermFrequencies,
] as const

export type ContractFrequency = (typeof allFrequencies)[number]

export const contractStatuses = [
  "draft",
  "active",
  "expiring",
  "expired",
  "terminated",
  "renewed",
] as const

export type ContractStatus = (typeof contractStatuses)[number]

// ── shared field helpers ─────────────────────────────────────────────────────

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

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

const omrRequired = z
  .string()
  .trim()
  .min(1, { message: "required" })
  .refine((value) => {
    const n = Number(value.replace(/[,\s]/g, ""))
    return Number.isFinite(n) && n > 0
  }, { message: "invalid" })

const omrOptional = z
  .string()
  .trim()
  .transform((value) => (value === "" ? "0" : value))
  .refine((value) => {
    const n = Number(value.replace(/[,\s]/g, ""))
    return Number.isFinite(n) && n >= 0
  }, { message: "invalid" })

const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")])
  .optional()
  .transform((value) => value === "on" || value === "true")

/**
 * The create/renew shape. end_date > start_date is a DB CHECK, refused here with
 * a friendly error rather than letting the insert fail. When pay_by_cheque is
 * on, a first cheque number containing a digit is required: a cheque with no
 * number cannot be tracked, and the number must advance across the run (first +
 * i). Nothing else refuses a plausible entry (§8.14).
 *
 * Short-stay terms (#9): the end date is DERIVED (start + count periods, the
 * checkout day), so end_date is not required from the form; a positive whole
 * term_count is, and an hourly let additionally needs its check-in time.
 * Cheques never apply to a short let — the form hides the section and the
 * action ignores it.
 */
export const contractSchema = z
  .object({
    // "required" rather than zod's default uuid message: the code is a
    // translation key (property.contracts.form.errors.*) on both the server
    // path and the client-side parse (phase 5, B — the forms validate inline
    // in the reader's language instead of the browser's native bubbles).
    unit_id: z.string().uuid({ message: "required" }),
    tenant_id: z.string().uuid({ message: "required" }),
    start_date: z
      .string()
      .trim()
      .min(1, { message: "required" })
      .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "invalid" }),
    end_date: z.string().trim().optional().default(""),
    rent_omr: omrRequired,
    payment_frequency: z.enum(allFrequencies),
    term_count: z.string().trim().optional().default(""),
    term_start_time: z.string().trim().optional().default(""),
    deposit_omr: omrOptional,
    municipality_attested: checkbox,
    attestation_number: trimmedOptional(120),
    attested_at: optionalDate,
    pay_by_cheque: checkbox,
    bank_name: trimmedOptional(160),
    account_name: trimmedOptional(160),
    first_cheque_number: trimmedOptional(60),
    // A commercial lease's own terms (0056): the municipality licence for the
    // activity at that address, what the tenant may trade, the sign they may
    // put up, and a rent-free fit-out from the start date to fit_out_until.
    licence_number: trimmedOptional(60),
    licence_expiry_date: optionalDate,
    permitted_activity: trimmedOptional(300),
    signage_rights: trimmedOptional(500),
    fit_out_until: optionalDate,
    notes: trimmedOptional(4000),
  })
  .superRefine((data, ctx) => {
    if (isShortTermFrequency(data.payment_frequency)) {
      const count = Number(data.term_count)
      if (!(data.term_count !== "" && Number.isInteger(count) && count > 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["term_count"],
          message: "countRequired",
        })
      }
      if (
        data.payment_frequency === "hourly" &&
        !/^\d{2}:\d{2}$/.test(data.term_start_time)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["term_start_time"],
          message: "timeRequired",
        })
      }
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_date"],
        // An empty end date on a recurring term reads "required", a malformed
        // one "invalid" — both are translation keys in form.errors.
        message: data.end_date === "" ? "required" : "invalid",
      })
    } else if (data.end_date <= data.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_date"],
        message: "endBeforeStart",
      })
    }
    // The fit-out runs inside the lease (contracts_fit_out_within_term): it
    // cannot start before the lease or reach its last day.
    if (
      data.fit_out_until &&
      /^\d{4}-\d{2}-\d{2}$/.test(data.end_date) &&
      (data.fit_out_until < data.start_date || data.fit_out_until >= data.end_date)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fit_out_until"],
        message: "fitOutOutsideTerm",
      })
    }
    if (data.pay_by_cheque && !(data.first_cheque_number && /\d/.test(data.first_cheque_number))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["first_cheque_number"],
        message: "chequeNumberRequired",
      })
    }
  })

export type ContractInput = z.infer<typeof contractSchema>
export type ContractFieldErrors = Partial<
  Record<keyof z.input<typeof contractSchema>, string>
>

// ── termination (§8.3) ───────────────────────────────────────────────────────

export const terminateSchema = z.object({
  terminated_at: DATE,
  termination_reason: z.string().trim().min(1).max(2000),
  deposit_returned_omr: omrOptional,
  deposit_returned_at: optionalDate,
})

export type TerminateInput = z.infer<typeof terminateSchema>
export type TerminateFieldErrors = Partial<
  Record<keyof z.input<typeof terminateSchema>, string>
>
