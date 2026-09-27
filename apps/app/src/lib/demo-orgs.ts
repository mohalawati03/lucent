import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * Every demo organisation — the template and each visitor's private copy
 * (0043's is_demo, which a copy inherits). The estate-wide jobs ask this once
 * per run and stand down for every id in it: a demo is fictional people with
 * fictional addresses, so it is never billed, never dunned and never mailed.
 *
 * Absence-safe like the rest of the billing plumbing: a database without
 * 0043 answers 42703, which here means "no demo is flagged" — an empty set,
 * and the job runs exactly as it did before.
 */
export const listDemoOrgIds = async (admin: SupabaseClient): Promise<Set<string>> => {
  const { data, error } = await admin.from("organizations").select("id").eq("is_demo", true)
  if (error) {
    if (error.code !== "42703") console.error("[demo:orgs]", error.message)
    return new Set()
  }
  return new Set(((data ?? []) as { id: string }[]).map((row) => row.id))
}
