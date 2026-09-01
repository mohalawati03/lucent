import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { BrandingForm, type BrandingData } from "@/components/settings/branding-form"
import { DEFAULT_CANVAS } from "@/components/theme/contrast"
import { LUCENT_ACCENT, LUCENT_PRIMARY } from "@/lib/brand"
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
  return { title: isOwner ? t("tabs.branding") : t("title") }
}

/**
 * The dedicated Branding tab (§8.12, §6): logo and brand colours, split out of
 * the organisation profile so an owner scanning the settings tabs finds it by
 * name. Owner only — branding is the owner's surface (§2) and RLS
 * (organizations_owner_update) refuses the write for anyone else.
 *
 * NO 2FA STEP-UP HERE, deliberately. §16 asks for a stepped-up session on the
 * surfaces where a compromised session costs MONEY — that is the payment
 * gateway credentials, and that gate stays. A logo and two hex colours are
 * cosmetic: the worst an attacker does is make the workspace ugly, which is
 * visible instantly and reversible in one click. Walling it cost far more than
 * it bought — an owner who had not enrolled was bounced to an enrolment screen
 * every time they tried to reach their own brand, and simply never got there.
 * 2FA remains available and encouraged on the Security tab; it is no longer a
 * door in front of the paint. RLS (organizations_owner_update) is, as always,
 * the real boundary.
 */
export default async function BrandingSettingsPage() {
  const user = await requireProductRole("property", "manager")
  if (!hasProductRole(user, "property", "owner")) notFound()

  const supabase = await createServerSupabase()

  // Three shapes of the same read, tried newest first. logo_wide_url arrives
  // with 0039 and background_color with 0037 (each column AND its
  // column-scoped grants together), so naming either against an older database
  // is a 400 — and this page must render on all three databases, because the
  // code ships ahead of the migrations and must not depend on the order.
  // Migrations apply in sequence, so 0039 implies 0037: the ladder steps down
  // one migration at a time until the row answers, and the last rung is the
  // exact query the page ran before either column existed.
  let data = (
    await supabase
      .from("organizations")
      .select("logo_url, logo_wide_url, primary_color, accent_color, background_color")
      .eq("id", user.orgId)
      .maybeSingle()
  ).data as {
    logo_url: string | null
    logo_wide_url?: string | null
    primary_color: string | null
    accent_color: string | null
    background_color?: string | null
  } | null

  if (!data) {
    data = (
      await supabase
        .from("organizations")
        .select("logo_url, primary_color, accent_color, background_color")
        .eq("id", user.orgId)
        .maybeSingle()
    ).data
  }

  if (!data) {
    data = (
      await supabase
        .from("organizations")
        .select("logo_url, primary_color, accent_color")
        .eq("id", user.orgId)
        .maybeSingle()
    ).data
  }

  if (!data) notFound()

  const branding: BrandingData = {
    logo_url: data.logo_url ?? null,
    // The wide lockup (note 48): "column not deployed" and "nothing uploaded"
    // read the same here — the form shows an empty wide plate either way.
    logo_wide_url: data.logo_wide_url ?? null,
    primary_color: data.primary_color ?? LUCENT_PRIMARY,
    accent_color: data.accent_color ?? LUCENT_ACCENT,
    // NULL is "the Lucent ground"; the form shows the control either way, and
    // shows it holding the wool, which is the truth of what is painted.
    background_color: data.background_color ?? DEFAULT_CANVAS,
  }

  return <BrandingForm branding={branding} />
}
