"use server"

import { brandingSchema } from "@/components/settings/schema"
import { getOrgContext, stampOrgRevision } from "@/lib/org"
import { createAdminClient } from "@/lib/supabase/admin"
import { demoSandboxOf, forgetOrg } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * "Your colours" in the demo (founder, 3 Oct 2026: the option to try brand
 * colours must be there in the demo). The Branding tab already does this, but
 * only for the Office owner, two clicks deep; here any persona — manager,
 * staff, landlord, tenant — can repaint THEIR OWN private copy from the demo
 * bar and watch the workspace and the portals take the colours at once.
 *
 * It writes with the service role because a manager or a tenant has no write
 * on the organisations row, so the checks that RLS would make are made here,
 * all of them on the server: the request resolves to a demo SANDBOX (never the
 * template, never a real office), the signed-in user's verified app_metadata
 * names that same sandbox, and the update itself is pinned to demo_sandbox =
 * true. Only the two colours move; nothing else on the row can be reached.
 */

export type DemoBrandResult = { ok: true } | { ok: false; error: "invalid" | "notDemo" | "server" }

const sandboxInScope = async (): Promise<string | null> => {
  const org = await getOrgContext()
  if (!org?.isSandbox) return null
  const supabase = await createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return demoSandboxOf(user) === org.id ? org.id : null
}

export async function applyDemoBrand(primary: string, accent: string): Promise<DemoBrandResult> {
  const parsed = brandingSchema.safeParse({ primary_color: primary, accent_color: accent })
  if (!parsed.success) return { ok: false, error: "invalid" }

  const sandboxId = await sandboxInScope()
  if (!sandboxId) return { ok: false, error: "notDemo" }

  const admin = createAdminClient()
  const { error } = await admin
    .from("organizations")
    .update({ primary_color: parsed.data.primary_color, accent_color: parsed.data.accent_color })
    .eq("id", sandboxId)
    .eq("demo_sandbox", true)
  if (error) {
    console.error("[demo:brand]", error.message)
    return { ok: false, error: "server" }
  }

  // The page in front of the visitor is repainted by the panel itself (the
  // Branding tab's morph). What follows makes every NEXT page agree: this
  // runtime's copy of the org is dropped, and the revision cookie makes the
  // proxy refetch its own on the next request. No revalidatePath: that would
  // make this action wait for a full re-render of the page behind the panel
  // (seconds, on the demo's dashboard) before the visitor could tap again.
  forgetOrg(sandboxId)
  await stampOrgRevision()
  return { ok: true }
}
