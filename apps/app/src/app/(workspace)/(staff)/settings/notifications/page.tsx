import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { EmailPrefsForm } from "@/components/notifications/email-prefs-form"
import type { EmailPrefs } from "@/lib/notifications/types"
import { requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/** The browser-tab title, the tab's own name (the buildings-page pattern). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings.tabs")
  return { title: t("notifications") }
}

/**
 * Notification email preferences (§8.13). Per-user: each person chooses which
 * trigger types the daily digest emails them, defaulting to all on. The row is
 * the caller's own (users_self_select / users_self_update), so no id from the
 * client is trusted — the session decides whose preferences these are.
 */
export default async function NotificationSettingsPage() {
  const user = await requireProductRole("property", "manager")

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("users")
    .select("notification_email_prefs")
    .eq("id", user.id)
    .maybeSingle()

  const prefs = (data?.notification_email_prefs ?? {}) as EmailPrefs

  return <EmailPrefsForm initial={prefs} />
}
