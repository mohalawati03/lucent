import { redirect } from "next/navigation"

import { Wizard, type WizardInitial } from "@/components/onboarding/wizard"
import { lucentSuiteUrl } from "@/components/workspace/links"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import type { OnboardingState } from "@/lib/onboarding/state"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The first-run wizard (§8.14). Owner-only: it is a new-owner flow, and
 * requireProductRole bounces anyone below owner to the product picker rather
 * than showing an empty screen.
 *
 * A set-up office (onboarding_completed_at stamped) never belongs here, so it is
 * redirected to its dashboard, EXCEPT in development, where the page still
 * renders so the seeded demo owner can walk the wizard and reset it from the dev
 * banner without a fresh org.
 */
export default async function OnboardingPage() {
  const user = await requireProductRole("property", "owner")
  const org = await getOrgContext()
  if (!org) redirect("/")

  const isDev = process.env.NODE_ENV !== "production"
  const supabase = await createServerSupabase()

  // Raw columns, not the cached OrgContext: primary_color/accent_color are
  // nullable here, and the null tells the wizard to start on the Lucent theme so
  // the step-4 morph is a real crossing rather than a no-op.
  const { data } = await supabase
    .from("organizations")
    .select(
      "name_en, name_ar, phone, cr_number, logo_url, primary_color, accent_color, onboarding_state, onboarding_completed_at"
    )
    .eq("id", org.id)
    .maybeSingle()

  const completedAt = (data?.onboarding_completed_at as string | null) ?? null
  if (completedAt && !isDev) redirect("/")

  const locale = await resolveLocale()
  const state = (data?.onboarding_state as OnboardingState | null) ?? {}
  const primary = data?.primary_color as string | null
  const accent = data?.accent_color as string | null

  const initial: WizardInitial = {
    state,
    office: {
      name_en: (data?.name_en as string) ?? "",
      name_ar: (data?.name_ar as string) ?? "",
      phone: (data?.phone as string) ?? "",
      cr_number: (data?.cr_number as string) ?? "",
    },
    logoUrl: (data?.logo_url as string | null) ?? null,
    branding: primary && accent ? { primary, accent } : null,
    isDev,
  }

  // Language is chosen inside the wizard (step 0); the layout picked the
  // reader's current language for the very first paint.
  void user
  return <Wizard locale={locale} initial={initial} suiteUrl={lucentSuiteUrl()} />
}
