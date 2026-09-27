"use server"

import { revalidatePath } from "next/cache"

import { platformTwoFactorSatisfied } from "@/lib/admin"
import { createServerSupabase } from "@/lib/supabase/server"

import type { ActionResult } from "./actions"

/**
 * The referral programme's admin writes (0047). Each is one definer RPC that
 * re-asserts platform admin AND aal2, refuses a blank reason, and writes the
 * trail line itself — so the database is the lock and the trail, and this
 * file only makes a refusal legible (the same shape as ./actions.ts).
 */

const gate = async (reason: string): Promise<ActionResult | string> => {
  if (!(await platformTwoFactorSatisfied())) return { ok: false, error: "twoFactor" }
  const trimmed = reason.trim()
  if (trimmed.length < 3) return { ok: false, error: "reason" }
  return trimmed
}

const run = async (
  affiliateId: string,
  fn: string,
  args: Record<string, unknown>
): Promise<ActionResult> => {
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc(fn, args)
  if (error) {
    console.error(`[admin:affiliates:${fn}]`, error.message)
    return { ok: false, error: error.message }
  }
  revalidatePath("/admin/affiliates")
  revalidatePath(`/admin/affiliates/${affiliateId}`)
  revalidatePath("/admin/notifications")
  return { ok: true }
}

export async function setAffiliateStatus(
  affiliateId: string,
  status: "active" | "suspended",
  reason: string
): Promise<ActionResult> {
  const r = await gate(reason)
  if (typeof r !== "string") return r
  return run(affiliateId, "admin_affiliate_set_status", {
    p_affiliate: affiliateId,
    p_status: status,
    p_reason: r,
  })
}

export async function voidReferral(
  affiliateId: string,
  referralId: string,
  reason: string
): Promise<ActionResult> {
  const r = await gate(reason)
  if (typeof r !== "string") return r
  return run(affiliateId, "admin_referral_void", { p_referral: referralId, p_reason: r })
}

export async function approveCommission(
  affiliateId: string,
  commissionId: string,
  reason: string
): Promise<ActionResult> {
  const r = await gate(reason)
  if (typeof r !== "string") return r
  return run(affiliateId, "admin_commission_approve", { p_commission: commissionId, p_reason: r })
}

export async function voidCommission(
  affiliateId: string,
  commissionId: string,
  reason: string
): Promise<ActionResult> {
  const r = await gate(reason)
  if (typeof r !== "string") return r
  return run(affiliateId, "admin_commission_void", { p_commission: commissionId, p_reason: r })
}

/** The net as the admin typed it, in OMR ("61.500"), to integer baisa. */
const omrToBaisa = (value: string): number | null => {
  const clean = value.trim().replace(/,/g, "")
  if (!/^\d+(\.\d{1,3})?$/.test(clean)) return null
  const [whole, fraction = ""] = clean.split(".")
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"))
}

export async function setCommissionNet(
  affiliateId: string,
  commissionId: string,
  netOmr: string,
  reason: string
): Promise<ActionResult> {
  const r = await gate(reason)
  if (typeof r !== "string") return r
  const net = omrToBaisa(netOmr)
  if (net === null) return { ok: false, error: "amount" }
  return run(affiliateId, "admin_commission_set_net", {
    p_commission: commissionId,
    p_net_baisa: net,
    p_reason: r,
  })
}

export async function recordPayout(
  affiliateId: string,
  commissionIds: string[],
  method: "bank_transfer" | "cash" | "other",
  reference: string,
  reason: string
): Promise<ActionResult> {
  const r = await gate(reason)
  if (typeof r !== "string") return r
  if (commissionIds.length === 0) return { ok: false, error: "selection" }
  return run(affiliateId, "admin_affiliate_record_payout", {
    p_affiliate: affiliateId,
    p_commission_ids: commissionIds,
    p_method: method,
    p_reference: reference.trim(),
    p_reason: r,
  })
}

export async function markNotificationsRead(ids: string[] | null): Promise<ActionResult> {
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_notifications_mark_read", { p_ids: ids })
  if (error) return { ok: false, error: error.message }
  revalidatePath("/admin/notifications")
  return { ok: true }
}
