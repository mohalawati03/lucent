"use server"

import { redirect } from "next/navigation"

import { createServerSupabase } from "@/lib/supabase/server"

/** Signs out of this browser everywhere the cookie reaches. */
export async function signOut() {
  const supabase = await createServerSupabase()
  await supabase.auth.signOut()
  redirect("/login")
}
