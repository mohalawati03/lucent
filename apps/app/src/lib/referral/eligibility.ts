import "server-only"

import { createServerSupabase } from "@/lib/supabase/server"

/**
 * §8.17: the day-90 referral prompt is shown at most once per year, and only
 * once the office is at least 90 days old. Both halves of that rule live in one
 * SECURITY DEFINER read, public.nps_prompt_eligible() (migration 0025), which
 * answers only about the calling user — the org age from their own org, and
 * whether THEY have responded in the last 365 days. Keeping the rule in SQL
 * means the eligibility a page trusts and the RLS a write is subject to read the
 * same clock and the same rows.
 *
 * A failure here is quiet: the prompt is a nicety, never a blocker, so any error
 * resolves to "do not show" rather than surfacing on the dashboard.
 */
export const isNpsPromptEligible = async (): Promise<boolean> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("nps_prompt_eligible")
  if (error) {
    console.error("[referral:eligible]", error.message)
    return false
  }
  return data === true
}
