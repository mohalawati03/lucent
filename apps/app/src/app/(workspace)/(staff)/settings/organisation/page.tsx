import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { OrgProfileForm, type OrgProfileData } from "@/components/settings/org-profile-form"
import { getSessionUser, hasProductRole, requireProductRole } from "@/lib/auth"
import { orgHasMoneyRecords } from "@/lib/settings/currency"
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
  return { title: isOwner ? t("tabs.organisation") : t("title") }
}

/**
 * Organisation profile (§8.12): identity, contact details and workspace
 * defaults. The logo and colours live on the dedicated Branding tab. Owner
 * only: the shared organisation row is the owner's surface (§2), and the write
 * is refused by RLS (organizations_owner_update) for anyone else. A manager
 * who guesses the URL gets a 404 rather than a form that would fail on save.
 *
 * The full row is read here (not the cached org header, which carries only a
 * subset) so every owner-writable column can be edited.
 *
 * No 2FA step-up: names, a CR number and a timezone are configuration, not
 * money. The step-up stays on the gateway credentials alone; 2FA is still
 * offered and encouraged on the Security tab.
 */
export default async function OrganisationSettingsPage() {
  const user = await requireProductRole("property", "manager")
  if (!hasProductRole(user, "property", "owner")) notFound()

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("organizations")
    .select(
      "name_en, name_ar, cr_number, vat_number, phone, email, address, governorate, default_language, timezone, currency, currency_exponent"
    )
    .eq("id", user.orgId)
    .maybeSingle()

  if (!data) notFound()

  /* Whether the currency may still be changed. This probe decides only what the
     FORM shows; public.set_org_currency() re-checks the same emptiness under
     the caller's own session and is the authority. Reads are RLS-scoped, so a
     probe can never see another office's ledger. */
  const currencyLocked = await orgHasMoneyRecords(supabase)

  const org: OrgProfileData = {
    name_en: (data.name_en as string | null) ?? "",
    name_ar: (data.name_ar as string | null) ?? "",
    cr_number: (data.cr_number as string | null) ?? "",
    vat_number: (data.vat_number as string | null) ?? "",
    phone: (data.phone as string | null) ?? "",
    email: (data.email as string | null) ?? "",
    address: (data.address as string | null) ?? "",
    governorate: (data.governorate as string | null) ?? "",
    default_language: data.default_language === "ar" ? "ar" : "en",
    timezone: (data.timezone as string | null) ?? "",
    /* Changeable while the ledger is still empty, frozen the moment it is not.
       Money is stored as integer minor units against this code and exponent, so
       re-labelling it after a single payment exists would misstate every
       historical figure on every screen and every PDF. The office is told which
       of the two states it is in and why. */
    currency: (data.currency as string | null) ?? "OMR",
    currency_exponent: Number(data.currency_exponent ?? 3),
  }

  return <OrgProfileForm org={org} currencyLocked={currencyLocked} />
}
