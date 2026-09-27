import "server-only"

import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The admin surface's read layer for the referral programme (0047). Like the
 * rest of components/admin/data.ts it runs under the signed-in admin's own
 * session — the definer functions re-check app.is_platform_admin() — and never
 * reaches for the service key. Every reader answers null when the programme
 * is not deployed yet (0047 unapplied), which the pages turn into a quiet note.
 */

export type AdminAffiliateRow = {
  id: string
  full_name: string
  email: string
  phone: string
  code: string
  status: "active" | "suspended"
  email_verified: boolean
  created_at: string
  clicks: number
  signups: number
  converted: number
  flagged: number
  pending_baisa: number
  eligible_baisa: number
  paid_baisa: number
}

export type AdminCommission = {
  id: string
  status: "pending" | "eligible" | "paid" | "void"
  gross_baisa: number
  net_baisa: number
  net_is_estimate: boolean
  net_overridden: boolean
  rate_bps: number
  cap_baisa: number
  amount_baisa: number
  payment_cleared_at: string
  eligible_at: string
  paid_at: string | null
  void_reason: string | null
  provider: string | null
  settlement_currency: string | null
  settlement_net_minor: number | null
}

export type AdminReferral = {
  id: string
  status: "signed_up" | "subscribed" | "converted" | "void"
  void_reason: string | null
  source: "link" | "code"
  flags: string[]
  first_name: string | null
  office: string | null
  prospect_email: string | null
  prospect_phone: string | null
  signed_up_at: string
  subscribed_at: string | null
  converted_at: string | null
  org_id: string | null
  org_name: string | null
  org_slug: string | null
  commission: AdminCommission | null
}

export type AdminAffiliateDetail = {
  affiliate: {
    id: string
    user_id: string
    code: string
    full_name: string
    email: string
    phone: string
    id_number: string
    bank_name: string
    iban: string
    status: "active" | "suspended"
    email_verified_at: string | null
    locale: "en" | "ar"
    created_at: string
  }
  clicks: number
  referrals: AdminReferral[]
  payouts: {
    id: string
    amount_baisa: number
    method: "bank_transfer" | "cash" | "other"
    reference: string | null
    note: string | null
    paid_at: string
  }[]
  events: {
    id: number
    action: string
    subject_type: string
    reason: string | null
    actor_id: string | null
    created_at: string
  }[]
}

export type AdminNotification = {
  id: string
  kind: string
  title_en: string
  title_ar: string
  body_en: string | null
  body_ar: string | null
  link: string | null
  created_at: string
  read_at: string | null
}

const call = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    if (error.code !== "42883" && error.code !== "PGRST202") console.error(`[admin:${fn}]`, error.message)
    return null
  }
  return (data as T | null) ?? null
}

export const listAffiliates = () => call<AdminAffiliateRow[]>("admin_affiliates_list")

export const getAffiliateDetail = (id: string) =>
  /^[0-9a-f-]{36}$/i.test(id)
    ? call<AdminAffiliateDetail>("admin_affiliate_detail", { p_affiliate: id })
    : Promise.resolve(null)

export const getNotificationFeed = (limit = 50) =>
  call<{ unread: number; items: AdminNotification[] }>("admin_notifications_feed", { p_limit: limit })
