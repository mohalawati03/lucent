"use server"

import { requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The day-90 referral / NPS actions (§8.17). Every write is the calling user's
 * own row: the server derives org_id and user_id from the session and the RLS
 * policies in 0025 refuse anything else, so a forged org or a colleague's id is
 * rejected at the database, not merely here. The office floor is STAFF — the
 * prompt is shown to whoever is looking at the dashboard, keyed on their own
 * identity, so anyone who can open it can answer or dismiss it.
 *
 * The flow is two steps by design so an abandoned answer still leaves its score:
 * submitNpsScore() writes the score immediately (which also closes the once-a-
 * year window at once), and completeNpsResponse() attaches the branch follow-up
 * to that same row — would_reference for a promoter, feedback for a detractor.
 */

const isBranchScore = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10

/** Record the 0–10 score. Returns the row id so the follow-up can complete it. */
export async function submitNpsScore(
  score: number
): Promise<{ ok: boolean; id?: string }> {
  const user = await requireProductRole("property", "staff")
  if (!isBranchScore(score)) return { ok: false }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("nps_responses")
    .insert({
      org_id: user.orgId,
      user_id: user.id,
      score,
      answered_at: new Date().toISOString(),
    })
    .select("id")
    .single()

  if (error) {
    console.error("[referral:score]", error.message)
    return { ok: false }
  }
  return { ok: true, id: (data as { id: string }).id }
}

/**
 * Attach the branch follow-up to the row submitNpsScore() created:
 *   · promoter (9–10) → wouldReference (§8.17: the ONLY thing we ask);
 *   · detractor (0–6) → feedback, the "what would improve it?" note.
 * A passive score (7–8) never calls this; its row is already complete.
 */
export async function completeNpsResponse(
  id: string,
  follow: { wouldReference?: boolean; feedback?: string }
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "staff")
  if (typeof id !== "string" || id.length === 0) return { ok: false }

  const patch: Record<string, unknown> = { answered_at: new Date().toISOString() }
  if (typeof follow.wouldReference === "boolean") {
    patch.would_reference = follow.wouldReference
  }
  if (typeof follow.feedback === "string") {
    const trimmed = follow.feedback.trim().slice(0, 2000)
    patch.feedback = trimmed.length > 0 ? trimmed : null
  }

  const supabase = await createServerSupabase()
  // The RLS update policy (0025) matches this row only if it is the caller's own
  // in the caller's own org, so the .eq('id') can only ever reach their row.
  const { error } = await supabase.from("nps_responses").update(patch).eq("id", id)
  if (error) {
    console.error("[referral:complete]", error.message)
    return { ok: false }
  }

  // §8.17: a detractor's note is meant for the founder. No email or WhatsApp
  // channel ships this step (spec line 63: Resend + in-app only, and the digest
  // is a separate builder's work), so the stored row IS the durable delivery —
  // it is what the step-13 platform-admin surface reads. A dispatch can be added
  // right here later, behind the same interface, without touching the UI.
  if (typeof patch.feedback === "string") {
    console.info("[referral:detractor-feedback] captured for founder review")
  }
  return { ok: true }
}

/** A quiet dismissal: a row with no score and a dismissed_at, which also closes
 *  the once-a-year window so the prompt does not return until next year. */
export async function dismissNps(): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "staff")
  const supabase = await createServerSupabase()
  const { error } = await supabase.from("nps_responses").insert({
    org_id: user.orgId,
    user_id: user.id,
    dismissed_at: new Date().toISOString(),
  })
  if (error) {
    console.error("[referral:dismiss]", error.message)
    return { ok: false }
  }
  return { ok: true }
}
