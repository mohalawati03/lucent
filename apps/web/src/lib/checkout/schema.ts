import { z } from "zod"

import { PLAN_CYCLES, UNITS_MAX, UNITS_MIN } from "@/lib/checkout/plan"

/**
 * Shared between the details form (client blur validation), the Server
 * Actions, and the checkout page's own re-read of its URL params. Error
 * messages are KEYS into the subscribe.details.errors messages namespace —
 * the client renders them translated; the server never returns display text.
 * (The same contract the contact lead-schema keeps.)
 */

/** Eastern Arabic (٠-٩) and Extended Arabic-Indic (۰-۹) digits → ASCII. */
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

/** The chooser's outcome: which cycle, and how many units. */
export const planSelectionSchema = z.object({
  plan: z.enum(PLAN_CYCLES, { error: "plan" }),
  units: z.coerce
    .number({ error: "units" })
    .int("units")
    .min(UNITS_MIN, "units")
    .max(UNITS_MAX, "units"),
})

/**
 * The +968 pattern: an 8-digit Omani number (2 landline, 7/9 mobile), with
 * the country code optional on input — visitors paste numbers in every
 * shape — and canonical "+968XXXXXXXX" on output, so the row in
 * checkout_requests is always dial-ready.
 */
const OMANI_PHONE = /^(?:\+968|00968|968)?([279]\d{7})$/

export const detailsSchema = z.object({
  officeName: z.string().trim().min(2, "officeName").max(150, "officeName"),
  contactName: z.string().trim().min(2, "contactName").max(100, "contactName"),
  // normalize BEFORE the format check — the format check runs on the piped value
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "email")
    .max(320, "emailInvalid")
    .pipe(z.email("emailInvalid")),
  phone: z
    .string()
    .trim()
    .min(1, "phone")
    .transform((value) => normalizeDigits(value).replace(/[\s()-]/g, ""))
    .refine((value) => OMANI_PHONE.test(value), "phoneInvalid")
    .transform((value) => `+968${value.match(OMANI_PHONE)?.[1] ?? value}`),
})

/** Everything the checkout step needs, carried in its URL. */
export const checkoutRequestSchema = planSelectionSchema.extend(
  detailsSchema.shape
)

export type PlanSelection = z.infer<typeof planSelectionSchema>
export type CheckoutDetails = z.infer<typeof detailsSchema>
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>

/** searchParams values arrive as string | string[] | undefined — take one. */
export const firstParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value
