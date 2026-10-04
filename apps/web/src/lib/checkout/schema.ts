import { z } from "zod"

import { PLAN_CYCLES, PLAN_KEYS } from "@/lib/checkout/plan"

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

/**
 * The chooser's outcome (0071): which plan — the office sells, or manages
 * rentals — which cycle, and whether it starts with the free week. In a URL
 * the free week is `trial=1`; anything else is a paid start.
 */
export const planSelectionSchema = z.object({
  plan: z.enum(PLAN_KEYS, { error: "plan" }),
  cycle: z.enum(PLAN_CYCLES, { error: "cycle" }),
  trial: z
    .unknown()
    .transform((value) => value === "1" || value === true || value === "true"),
})

/**
 * The +968 pattern: an 8-digit Omani number (2 landline, 7/9 mobile), with
 * the country code optional on input — visitors paste numbers in every
 * shape — and canonical "+968XXXXXXXX" on output, so the row in
 * checkout_requests is always dial-ready.
 */
const OMANI_PHONE = /^(?:\+968|00968|968)?([279]\d{7})$/

/**
 * A DNS label: lowercase letters, digits, hyphens; no leading or trailing
 * hyphen. Length (2-63) is checked separately so "too short" can speak with
 * its own error key instead of a generic format complaint.
 */
const SUBDOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/

/** The root every workspace address hangs off — display only on this site. */
export const WORKSPACE_ROOT_DOMAIN = "lucentsuite.com"

/**
 * Names an office must not claim as its workspace address — the platform's
 * own surfaces and infrastructure hosts. KEEP IN SYNC with the platform's
 * RESERVED_SUBDOMAINS in apps/app/src/lib/supabase/org-lookup.ts: the proxy
 * over there refuses these hosts, so a slug admitted here but reserved there
 * would provision a workspace nobody can ever reach.
 */
export const RESERVED_SUBDOMAINS = [
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "cdn",
  "demo",
  "mail",
  "partners",
  "static",
  "status",
  "www",
] as const

/**
 * Display-only guard for a slug that arrives from somewhere untrusted (a
 * query param, charge metadata): says nothing about availability, only that
 * the string is shaped like a workspace address and safe to print.
 */
export const isWorkspaceSlug = (value: string) =>
  value.length >= 2 && value.length <= 63 && SUBDOMAIN_PATTERN.test(value)

export const detailsSchema = z.object({
  officeName: z.string().trim().min(2, "officeName").max(150, "officeName"),
  // normalize first — visitors type with stray spaces and capitals; the
  // canonical lowercase slug is what every later seam (row, RPC, metadata,
  // provisioning) sees
  subdomain: z
    .string()
    .trim()
    .transform((value) => value.toLowerCase().replace(/\s+/g, ""))
    .refine((value) => value.length >= 2, "subdomain")
    .refine(
      (value) => value.length <= 63 && SUBDOMAIN_PATTERN.test(value),
      "subdomainFormat"
    )
    .refine(
      (value) => !(RESERVED_SUBDOMAINS as readonly string[]).includes(value),
      "subdomainReserved"
    ),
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
  // A partner's referral code (0047), typed at signup. Optional, and used
  // only when no partner LINK came first — the link's cookie is the first
  // touch, and the first touch wins.
  ref: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase().replace(/\s+/g, ""))
    .refine((value) => value === "" || /^[A-Z0-9]{6,12}$/.test(value), "referralCode")
    .optional()
    .transform((value) => (value ? value : undefined)),
})

/** Everything the checkout step needs, carried in its URL. */
export const checkoutRequestSchema = planSelectionSchema.extend(
  detailsSchema.shape
)

export type PlanSelection = z.infer<typeof planSelectionSchema>
export type CheckoutDetails = z.infer<typeof detailsSchema>
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>

/** The chooser's selection as a query string's worth of fields. */
export const selectionQuery = (selection: PlanSelection): Record<string, string> => ({
  plan: selection.plan,
  cycle: selection.cycle,
  ...(selection.trial ? { trial: "1" } : {}),
})

/** The request as a query string's worth of fields — every step's URL. */
export function requestQuery(request: CheckoutRequest): Record<string, string> {
  return {
    ...selectionQuery(request),
    officeName: request.officeName,
    subdomain: request.subdomain,
    contactName: request.contactName,
    email: request.email,
    phone: request.phone,
    ...(request.ref ? { ref: request.ref } : {}),
  }
}

/** searchParams values arrive as string | string[] | undefined — take one. */
export const firstParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value
