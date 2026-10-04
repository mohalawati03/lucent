"use server"

import { revalidatePath } from "next/cache"

import { platformTwoFactorSatisfied } from "@/lib/admin"
import { createServerSupabase } from "@/lib/supabase/server"

import type { ActionResult } from "./actions"

/**
 * The sales pipeline's admin writes (0052). Each is one definer RPC that
 * re-asserts platform admin AND aal2 and validates every field itself, so the
 * database is the lock; this file only makes a refusal legible.
 */

export type ProspectFields = {
  name: string
  office_name: string
  phone: string
  email: string
  area: string
  unit_count: string
  plan_interest: string
  current_system: string
  source: string
  stage: string
  next_action_date: string
  notes: string
}

const legible = (message: string): string => {
  if (/name is required/.test(message)) return "name"
  if (/phone number or an email/.test(message)) return "contact"
  if (/email address is not valid/.test(message)) return "email"
  return "error"
}

export async function saveProspect(id: string | null, fields: ProspectFields): Promise<ActionResult> {
  if (!(await platformTwoFactorSatisfied())) return { ok: false, error: "twoFactor" }
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_prospect_save", { p_id: id, p: fields })
  if (error) {
    console.error("[admin:prospects:save]", error.message)
    return { ok: false, error: legible(error.message) }
  }
  revalidatePath("/admin/prospects")
  revalidatePath("/admin")
  return { ok: true }
}

export async function deleteProspect(id: string): Promise<ActionResult> {
  if (!(await platformTwoFactorSatisfied())) return { ok: false, error: "twoFactor" }
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_prospect_delete", { p_id: id })
  if (error) {
    console.error("[admin:prospects:delete]", error.message)
    return { ok: false, error: "error" }
  }
  revalidatePath("/admin/prospects")
  revalidatePath("/admin/notifications")
  return { ok: true }
}
