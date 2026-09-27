import "server-only"

import { redirect } from "next/navigation"
import { cache } from "react"

import { publicEnv } from "@/lib/env"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * THE PARTNER PORTAL (0047) — partners.<root>, the referral programme's own
 * door. A partner is a Supabase auth user with an affiliates row and nothing
 * else: no users row, no tenant or owner link, so every office and portal
 * guard in the property app already refuses them, and the workspace sign-in
 * refuses them by name as well (app_metadata.affiliate). What a partner may
 * read comes from ONE definer function, public.affiliate_portal(), keyed on
 * auth.uid() and masked by construction.
 */

export type PartnerStatus = "pending" | "ready" | "paid" | "void"

export type PartnerPortal = {
  profile: {
    full_name: string
    email: string
    phone: string
    id_number_last4: string
    bank_name: string
    iban: string
    code: string
    status: "active" | "suspended"
    email_verified: boolean
    locale: "en" | "ar"
    joined_at: string
  }
  stats: { clicks: number; signups: number; converted: number; lifetime_baisa: number }
  balances: { pending_baisa: number; eligible_baisa: number; paid_baisa: number }
  referrals: {
    id: string
    first_name: string | null
    office: string | null
    signed_up_at: string
    status: PartnerStatus
    commission_baisa: number | null
    eligible_at: string | null
    /** The payout that paid this commission (0049) — absent before it. */
    payout_id?: string | null
  }[]
  payouts: {
    id: string
    paid_at: string
    amount_baisa: number
    method: "bank_transfer" | "cash" | "other"
    reference: string | null
  }[]
}

/** The signed-in partner's whole dashboard, or null for anyone else. */
export const getPartnerPortal = cache(async (): Promise<PartnerPortal | null> => {
  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data, error } = await supabase.rpc("affiliate_portal")
  if (error) {
    // 42883 / PGRST202 before 0047: the programme is not open yet.
    if (error.code !== "42883" && error.code !== "PGRST202") {
      console.error("[partners:portal]", error.message)
    }
    return null
  }
  return (data as PartnerPortal | null) ?? null
})

/** The page guard: the partner's dashboard, or the sign-in page. */
export const requirePartner = async (): Promise<PartnerPortal> => {
  const portal = await getPartnerPortal()
  if (!portal) redirect("/partners/login")
  return portal
}

/** Where a partner's link points: the marketing site's front page. */
export const marketingSiteUrl = (): string => {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "")
  if (configured) return configured
  if (process.env.NODE_ENV === "development") return "http://localhost:3000"
  const { protocol, rootDomain } = publicEnv()
  return `${protocol}://${rootDomain}`
}

/** A phone number in E.164: an 8-digit Omani number gains +968; others keep their own code. */
export const normalizePhone = (raw: string): string | null => {
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s()-]/g, "")
  if (/^[279]\d{7}$/.test(digits)) return `+968${digits}`
  if (/^00\d{8,15}$/.test(digits)) return `+${digits.slice(2)}`
  if (/^\+\d{8,15}$/.test(digits)) return digits
  return null
}

/** An IBAN, spaces removed and upper-cased, that passes the ISO 13616 mod-97 check. */
export const normalizeIban = (raw: string): string | null => {
  const iban = raw.replace(/\s+/g, "").toUpperCase()
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(iban)) return null
  const rearranged = iban.slice(4) + iban.slice(0, 4)
  let remainder = 0
  for (const char of rearranged) {
    const value = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97
  }
  return remainder === 1 ? iban : null
}

/** A civil ID or passport number: letters and digits only. */
export const normalizeIdNumber = (raw: string): string | null => {
  const value = raw.replace(/\s+/g, "").toUpperCase()
  return /^[A-Z0-9]{5,20}$/.test(value) ? value : null
}
