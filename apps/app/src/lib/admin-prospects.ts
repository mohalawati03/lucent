import "server-only"

import { listMonthBaisa } from "@/lib/billing/pricing"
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

export const PROSPECT_INTERESTS = ["rental", "sales", "both"] as const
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
  interest: (typeof PROSPECT_INTERESTS)[number] | null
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
 * The open pipeline at today's list price (0064, the update §7): every prospect
 * still in play — neither won nor lost — that told us its unit count, each at
 * one month of 0.950 a unit within the 25 / 250 OMR minimum and maximum.
 * Prospects with no count are counted but add nothing, rather than a guess.
 */
export const pipelineForecast = (
  prospects: Prospect[]
): { open: number; units: number; monthBaisa: number } => {
  let open = 0
  let units = 0
  let monthBaisa = 0
  for (const p of prospects) {
    if (p.stage === "won" || p.stage === "lost") continue
    open += 1
    if (p.unit_count === null || p.unit_count <= 0) continue
    units += p.unit_count
    monthBaisa += listMonthBaisa(p.unit_count)
  }
  return { open, units, monthBaisa }
}
