import "server-only"

import { cache } from "react"

import { LUCENT_ACCENT, LUCENT_PRIMARY } from "@/lib/brand"
import { createAdminClient } from "@/lib/supabase/admin"
import { demoTemplateSlug } from "@/lib/supabase/org-lookup"

/** The colours the demo office was made with — what "Reset" goes back to. */
export const demoTemplateColours = cache(async (): Promise<{ primary: string; accent: string }> => {
  const admin = createAdminClient()
  const { data } = await admin
    .from("organizations")
    .select("primary_color, accent_color")
    .eq("slug", demoTemplateSlug())
    .maybeSingle()
  const row = data as { primary_color: string | null; accent_color: string | null } | null
  return { primary: row?.primary_color || LUCENT_PRIMARY, accent: row?.accent_color || LUCENT_ACCENT }
})
