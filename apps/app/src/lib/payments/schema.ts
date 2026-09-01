import { z } from "zod"

/**
 * Step 5 payments (§8.5), the shared source of truth for the payments UI and the
 * record-payment engine. The five methods are the payment_method enum from 0003,
 * in enum order. "Record every method: cash, cheque, bank transfer, card, and
 * online" — in this step every one is an OFFICE ACTION recording money the office
 * already received; the online GATEWAY (checkout sessions, webhooks) is step 14
 * and not built here, so "online" means only "the office marked that an online
 * payment settled".
 *
 * The components' schema barrel re-exports PAYMENT_METHODS, METHODS_WITH_REFERENCE,
 * PaymentMethod and paymentMethodSchema from here, so the form and the engine
 * agree on the methods and never drift (§14 rule 5).
 */
export const PAYMENT_METHODS = ["cash", "cheque", "bank_transfer", "card", "online"] as const

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const paymentMethodSchema = z.enum(PAYMENT_METHODS)

/**
 * The methods for which a reference is meaningful. Bank transfer is a first-class
 * method with a reference field (§8.5); card and online carry an authorisation or
 * gateway reference. Cash has none, and a cheque is recorded through the cheque
 * module, so a reference is not solicited for it here.
 */
export const METHODS_WITH_REFERENCE: readonly PaymentMethod[] = ["bank_transfer", "card", "online"]

/**
 * The record-payment engine's input, validated on the server before it reaches
 * the RPC (§14 rule 5). amount is already integer baisa (§7) — the OMR-to-baisa
 * conversion happens in the calling action at the presentation boundary, never
 * here. contractId is required; rentChargeId names the specific charge the office
 * is settling, and when it is null the engine allocates the amount oldest-first
 * across the contract's outstanding charges. receivedAt is a timestamptz string;
 * null means now.
 */
export const recordPaymentSchema = z.object({
  contractId: z.string().uuid(),
  rentChargeId: z.string().uuid().nullish(),
  amountBaisa: z.number().int().positive(),
  method: paymentMethodSchema,
  reference: z.string().trim().max(200).nullish(),
  chequeId: z.string().uuid().nullish(),
  receivedAt: z.string().nullish(),
  notes: z.string().trim().max(2000).nullish(),
})

export type RecordPaymentArgs = z.input<typeof recordPaymentSchema> & {
  /** Accepted for call-site convenience; the org is derived from the session in the RPC. */
  orgId?: string
}
