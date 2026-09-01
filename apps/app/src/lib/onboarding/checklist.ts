import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

import { readOnboarding } from "./read-state"

/**
 * The dashboard setup-checklist data source (§8.14 "after the wizard"). The
 * wizard owns this state; the dashboard owns where the card sits. It catches the
 * steps he skipped without nagging him during setup, and each item is a real
 * fact re-checked here, not just a flag: he may have added a logo through
 * settings after skipping it in the wizard, and the card must notice.
 *
 * The card disappears for good once everything is done OR once he dismisses it
 * (checklistDismissed in onboarding_state). Until onboarding itself is complete
 * there is no card at all, so the wizard is never competing with its own
 * follow-up.
 */

export type ChecklistItem = {
  key: "logo" | "tenants" | "contracts" | "team"
  href: "/onboarding" | "/tenants/new" | "/contracts/new"
  done: boolean
}

export type Checklist = {
  show: boolean
  items: ChecklistItem[]
  doneCount: number
  total: number
}

const HIDDEN: Checklist = { show: false, items: [], doneCount: 0, total: 0 }

export const buildChecklist = async (): Promise<Checklist> => {
  const org = await getOrgContext()
  if (!org) return HIDDEN

  const { state, completedAt } = await readOnboarding()

  // No card until the wizard is finished, and none once he has waved it away.
  if (!completedAt || state.checklistDismissed) return HIDDEN

  const supabase = await createServerSupabase()

  // head:true counts without hauling rows back; RLS scopes each to the org. A
  // team of more than one means he has invited someone (his own row is always
  // there). These four run together.
  const [tenants, contracts, team] = await Promise.all([
    supabase.from("tenants").select("id", { count: "exact", head: true }),
    supabase.from("contracts").select("id", { count: "exact", head: true }),
    supabase.from("users").select("id", { count: "exact", head: true }),
  ])

  // Each item links where the task is actually done. Logo and team are covered
  // by the wizard itself (branding lives there, and team invites); tenants and
  // contracts have their own real pages. Team/account settings (§8.12) is a
  // sibling step-6b feature; when it lands, logo and team can point at it.
  const items: ChecklistItem[] = [
    { key: "logo", href: "/onboarding", done: Boolean(org.logoUrl) },
    {
      key: "tenants",
      href: "/tenants/new",
      done: (tenants.count ?? 0) > 0,
    },
    {
      key: "contracts",
      href: "/contracts/new",
      done: (contracts.count ?? 0) > 0,
    },
    {
      key: "team",
      href: "/onboarding",
      done: (team.count ?? 0) > 1 || (state.invitesSent ?? 0) > 0,
    },
  ]

  const doneCount = items.filter((item) => item.done).length

  // Everything done: the card has served its purpose and clears itself.
  if (doneCount === items.length) return HIDDEN

  return { show: true, items, doneCount, total: items.length }
}
