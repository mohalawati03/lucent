import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { NumberingForm, type NumberingData } from "@/components/settings/numbering-form"
import { getSessionUser, hasProductRole, requireProductRole } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The browser-tab title. For anyone but the owner the page 404s, and the 404
 * must not confirm the tab exists — so the title is the tab's name only for
 * the owner, and the plain settings title for everyone else.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings")
  const user = await getSessionUser()
  const isOwner = user != null && hasProductRole(user, "property", "owner")
  return { title: isOwner ? t("tabs.numbering") : t("title") }
}

/**
 * Receipt and contract numbering (§8.12). Owner only, mirroring
 * org_settings_owner_update: a manager set a fake prefix once and the office's
 * next receipt printed it (0006), so numbering sits with billing and branding.
 * The counters are shown read-only; only the prefixes are writable.
 *
 * No 2FA step-up: numbering is a configuration surface, and
 * public.guard_org_numbering() already refuses any prefix that would re-issue a
 * number already printed on paper — the damage a stolen session could do here
 * is bounded by the database, not by a second factor. The step-up stays where
 * money lives (payment gateway credentials).
 */
export default async function NumberingSettingsPage() {
  const user = await requireProductRole("property", "manager")
  if (!hasProductRole(user, "property", "owner")) notFound()

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("org_settings")
    .select("receipt_prefix, receipt_next_number, contract_prefix, contract_next_number")
    .eq("org_id", user.orgId)
    .maybeSingle()

  const numbering: NumberingData = {
    receipt_prefix: (data?.receipt_prefix as string | null) ?? "",
    receipt_next_number: Number(data?.receipt_next_number ?? 1),
    contract_prefix: (data?.contract_prefix as string | null) ?? "",
    contract_next_number: Number(data?.contract_next_number ?? 1),
  }

  return <NumberingForm data={numbering} />
}
