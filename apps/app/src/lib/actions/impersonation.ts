"use server"

import { redirect } from "next/navigation"

import { createServerSupabase } from "@/lib/supabase/server"

/**
 * End the caller's own active impersonation. Calls public.end_impersonation()
 * (0026) over the Data API as the signed-in admin, which is idempotent and
 * refuses anyone who is not the admin who opened it and not still a platform
 * admin — so a stray or replayed submission does nothing. Nothing here trusts
 * the form beyond the session id it names; authorisation is the RPC's.
 */
export async function endImpersonation(formData: FormData): Promise<void> {
  const sessionId = String(formData.get("sessionId") ?? "").trim()
  if (sessionId) {
    const supabase = await createServerSupabase()
    await supabase.rpc("end_impersonation", { p_session_id: sessionId })
  }
  redirect("/")
}
