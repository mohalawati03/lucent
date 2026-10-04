import "server-only"

import { MIXED_MONTH_BAISA, PLAN_PRICES_BAISA } from "@/lib/billing/pricing"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The admin surface's read layer for the sales pipeline (0052). Like
 * lib/admin-affiliates.ts it runs under the signed-in admin's own session —
 * the definer function re-checks app.is_platform_admin() — and never reaches
 * for the service key. Null when the pipeline is not deployed yet (0052
 * unapplied), which the page turns into a quiet note.
 */

export const PROSPECT_STAGES = ["lead", "contacted", "demo", "proposal", "won", "lost"] as const
export type ProspectStage = (typeof PROSPECT_STAGES)[number]

export const PROSPECT_SOURCES = [
  "website",
  "instagram",
  "call_in",
  "whatsapp",
  "referral",
  "walk_in",
  // 0067: a pin on the Oman buildings map, turned into a lead
  "field_map",
  "other",
] as const
export type ProspectSource = (typeof PROSPECT_SOURCES)[number]

/** 0071: the one qualifying question — "أنتم تبيعون ولا تديرون؟" — or not asked yet. */
export const PROSPECT_PLANS = ["sales", "rental", "unknown"] as const
export const PROSPECT_SYSTEMS = ["excel", "notebook", "software", "nothing"] as const

export type Prospect = {
  id: string
  created_at: string
  updated_at: string
  name: string
  office_name: string | null
  phone: string | null
  email: string | null
  area: string | null
  unit_count: number | null
  plan_interest: (typeof PROSPECT_PLANS)[number]
  current_system: (typeof PROSPECT_SYSTEMS)[number] | null
  message: string | null
  source: ProspectSource
  stage: ProspectStage
  next_action_date: string | null
  notes: string | null
  locale: "en" | "ar" | null
  source_page: string | null
}

export const listProspects = async (): Promise<Prospect[] | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_prospects_list")
  if (error) {
    console.error("[admin:prospects]", error.message)
    return null
  }
  return (data ?? []) as Prospect[]
}

/**
 * The open pipeline at the plans' prices (0071): every prospect still in play
 * — neither won nor lost — at one month of the plan it was asked about: 29 OMR
 * for an office that sells, 49 for one that manages rentals, and the two's
 * average, 39, for one not asked yet.
 */
export const pipelineForecast = (
  prospects: Prospect[]
): { open: number; sales: number; rental: number; unknown: number; monthBaisa: number } => {
  const forecast = { open: 0, sales: 0, rental: 0, unknown: 0, monthBaisa: 0 }
  for (const p of prospects) {
    if (p.stage === "won" || p.stage === "lost") continue
    forecast.open += 1
    const plan = p.plan_interest === "sales" || p.plan_interest === "rental" ? p.plan_interest : "unknown"
    forecast[plan] += 1
    forecast.monthBaisa += plan === "unknown" ? MIXED_MONTH_BAISA : PLAN_PRICES_BAISA[plan].monthly
  }
  return forecast
}
