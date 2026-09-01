import { z } from "zod"

import type { InviteDelivery } from "@/lib/notifications/invite-email"

/**
 * Shared Zod schemas for the settings surface (§8.12), validated on the client
 * and again in the server action (§14 rule 5). Only the columns the 0006 client
 * grant allows appear here: slug, custom_domain and every billing column are
 * absent by construction, because a schema that cannot name them cannot carry
 * them into an update (§4, §11).
 */

/** A brand colour is a six-digit hex, the form the picker and contrast.ts speak. */
const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "color")

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().default("")

// ── organisation profile ─────────────────────────────────────────────────────

export const orgProfileSchema = z.object({
  // name_en is `not null` on the row, so it is the one required field. No
  // blocking validation beyond presence: the office fixes typos later (§8.14).
  name_en: z.string().trim().min(1, "required").max(160),
  name_ar: optionalText(160),
  cr_number: optionalText(40),
  vat_number: optionalText(40),
  phone: optionalText(40),
  email: z
    .union([z.literal(""), z.email("email")])
    .optional()
    .default(""),
  address: optionalText(400),
  governorate: optionalText(80),
  default_language: z.enum(["en", "ar"]).default("en"),
  timezone: optionalText(60),
})

export type OrgProfileValues = z.infer<typeof orgProfileSchema>
export type OrgProfileFieldErrors = Partial<Record<keyof OrgProfileValues, string>>

export type OrgProfileState = {
  ok: boolean
  fieldErrors?: OrgProfileFieldErrors
  formError?: string
}

// ── branding (owner only) ────────────────────────────────────────────────────
//
// The logo and the brand colours, split onto their own settings tab (§6) so an
// owner scanning the tab strip finds "Branding" by name. The logo files — the
// square mark and the wide lockup (note 48) alike — ride the FormData outside
// the schema (sniffed and size-capped in the action); only the colours are
// validated here.
//
// background_color is optional where the pair is not: the control always posts
// it, but the COLUMN it lands in arrives with 0037 and the action writes it
// only where the row can carry it — an optional field is what lets one schema
// serve both database shapes without lying about either.

export const brandingSchema = z.object({
  primary_color: hexColor,
  accent_color: hexColor,
  background_color: hexColor.optional(),
})

export type BrandingValues = z.infer<typeof brandingSchema>
export type BrandingFieldErrors = Partial<Record<keyof BrandingValues, string>>

export type BrandingState = {
  ok: boolean
  fieldErrors?: BrandingFieldErrors
  formError?: string
}

// ── my profile (every member, about themselves only) ─────────────────────────
//
// Deliberately NOT part of the team roster's shape. A manager changes a
// colleague's ROLE and whether they are active; nobody but the person changes
// their own name or face. The two live in different actions with different
// scopes for that reason.

export type ProfileFieldErrors = { name?: string }

export type ProfileState = {
  ok: boolean
  fieldErrors?: ProfileFieldErrors
  formError?: string
}

// ── ledger currency (owner only, and only while the books are empty) ─────────
//
// Not part of orgProfileSchema on purpose. Every other field on that form is a
// label the office may correct at will; this one changes the meaning of every
// integer already stored, so it posts on its own, through its own RPC, with its
// own refusal. The value is validated against the currency_code enum in
// lib/settings/currency.ts, and the exponent is never sent — the database
// derives it from the code.

export type CurrencyState = {
  ok: boolean
  /** The code actually stored, echoed back so the form can confirm it. */
  currency?: string
  formError?: string
}

// ── numbering (owner only) ───────────────────────────────────────────────────
//
// The prefixes are owner-writable; the next-number counters are on NO client
// grant and only ever move forward (0006 guard_org_numbering). We do not send
// the counters at all — the UI shows them read-only.

export const numberingSchema = z.object({
  receipt_prefix: optionalText(16),
  contract_prefix: optionalText(16),
})

export type NumberingValues = z.infer<typeof numberingSchema>
export type NumberingFieldErrors = Partial<Record<keyof NumberingValues, string>>

export type NumberingState = {
  ok: boolean
  fieldErrors?: NumberingFieldErrors
  /** The guard's refusal (a rewind or a prefix that would re-issue a number). */
  formError?: string
}

// ── invitation ───────────────────────────────────────────────────────────────
//
// A team invite is an office invite: role is manager or staff only. A portal
// invite (owner_portal, tenant_portal) is NOT a team invite (§8.12) and is never
// issued from this form.

export const OFFICE_ROLES = ["staff", "manager"] as const
export type OfficeRole = (typeof OFFICE_ROLES)[number]

export const inviteSchema = z.object({
  email: z.email("email").max(254),
  role: z.enum(OFFICE_ROLES),
})

export type InviteValues = z.infer<typeof inviteSchema>

export type InviteState =
  | { ok: false; error?: string }
  | {
      ok: true
      /** The raw token exists exactly once (§8.12); surfaced so the inviter can
          also share the link by hand alongside the emailed invitation. */
      link: string
      email: string
      role: OfficeRole
      /** How the invitation actually went out: emailed through a live channel,
          or link-only (no RESEND_API_KEY, or the send failed). The UI states
          whichever is true. */
      delivery: InviteDelivery
    }
