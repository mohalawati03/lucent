import "server-only"

import type { Locale } from "@/i18n/config"
import { displayName } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The office's people who can be named as an agent: everyone active on the
 * team with a role on the property workspace. Read under the caller's own
 * session, so it is only ever their own office.
 */
export const loadColleagues = async (locale: Locale): Promise<{ id: string; label: string }[]> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("users")
    .select("id, name, name_ar, user_product_roles(product)")
    .eq("is_active", true)
    .order("name", { ascending: true })
  if (error) console.error("[sales:colleagues]", error.message)
  return ((data ?? []) as { id: string; name: string; name_ar: string | null; user_product_roles: { product: string }[] }[])
    .filter((u) => u.user_product_roles?.some((r) => r.product === "property"))
    .map((u) => ({ id: u.id, label: displayName(u.name, u.name_ar, locale) }))
}
