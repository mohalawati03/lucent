import { z } from "zod"

/**
 * The cheque lifecycle (§8.2), the enum order in 0003. The management surface is
 * manager+ (§2, RLS after 0011), so these types are only ever handled on a
 * manager screen or in a manager-gated server action.
 */
export const CHEQUE_STATUSES = [
  "pending",
  "deposited",
  "cleared",
  "bounced",
  "replaced",
  "returned",
  "cancelled",
] as const

export type ChequeStatus = (typeof CHEQUE_STATUSES)[number]

/** How public.transition_cheques (0012) classifies each id it was handed. */
export type TransitionOutcome = "updated" | "skipped" | "not_found"

export type TransitionRow = {
  id: string
  outcome: TransitionOutcome
  from_status: ChequeStatus | null
}

/**
 * The result of a bulk (or single) status action. The action never throws for a
 * cheque that was in the wrong state: it reports, per id, what happened, so the
 * office learns which cheques it just deposited and which it refused and why
 * (§8.2 "refuses cheques not in a depositable state rather than silently
 * mangling them"). `rows` is empty when nothing was eligible to send.
 */
export type BulkResult = {
  ok: boolean
  message?: "readOnly" | "server"
  rows: TransitionRow[]
}

/** One cheque and the status it must be restored to, carried by an Undo toast. */
export type RestoreItem = { id: string; status: ChequeStatus }

export type ReplaceFieldErrors = Partial<
  Record<"cheque_number" | "due_date" | "amount_omr" | "reason", string>
>

export type BounceFormState = {
  ok: boolean
  /** The replacement cheque id, when one was created. */
  id?: string
  message?:
    | "invalid"
    | "readOnly"
    | "server"
    | "chequeExists"
    | "notEligible"
  fieldErrors?: ReplaceFieldErrors
}

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "invalid")

/**
 * The replacement cheque the office writes when one bounces. The number is
 * office-supplied and never invented (§8.2): it is what is printed on the paper
 * cheque in the manager's hand, and it is unique per org through the partial
 * index the RPC trips as 23505. Amount is entered in OMR and turned into integer
 * baisa in the action (§7); the replacement may carry the same or an adjusted
 * amount.
 */
export const replacementSchema = z.object({
  cheque_number: z.string().trim().min(1, "required").max(40, "tooLong"),
  due_date: isoDate,
  amount_omr: z.string().trim().min(1, "required"),
  bank_name: z.string().trim().max(120).optional().default(""),
  account_name: z.string().trim().max(120).optional().default(""),
  reason: z.string().trim().max(2000).optional().default(""),
})

export const bounceOnlySchema = z.object({
  reason: z.string().trim().min(1, "required").max(2000, "tooLong"),
})
