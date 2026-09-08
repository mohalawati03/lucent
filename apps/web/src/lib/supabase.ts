import "server-only"

import { createClient } from "@supabase/supabase-js"

/**
 * Server-only client for the anonymous lead insert. Env vars are deliberately
 * NOT NEXT_PUBLIC_ — the insert runs in a Server Action, so the anon key
 * never ships to the browser. Returns null while the Supabase project
 * doesn't exist yet; submit-lead degrades gracefully.
 */
export function getSupabase() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}
