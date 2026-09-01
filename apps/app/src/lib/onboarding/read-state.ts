import "server-only"

import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

import type { OnboardingSnapshot, OnboardingState } from "./state"

/**
 * The office's onboarding row, read under the caller's session so RLS answers.
 * Server-only: it reaches next/headers and the request-scoped Supabase client,
 * so it lives apart from state.ts, which is pure and safe to import into the
 * client wizard. Returns a set-up default when nothing resolves, so a caller
 * never has to distinguish "no org" from "no state".
 */
export const readOnboarding = async (): Promise<OnboardingSnapshot> => {
  const org = await getOrgContext()
  if (!org) return { state: {}, completedAt: new Date().toISOString() }

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("organizations")
    .select("onboarding_state, onboarding_completed_at")
    .eq("id", org.id)
    .maybeSingle()

  const state = (data?.onboarding_state as OnboardingState | null) ?? {}
  const completedAt = (data?.onboarding_completed_at as string | null) ?? null
  return { state, completedAt }
}
