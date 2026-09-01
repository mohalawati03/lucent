import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import {
  PayeeSettings,
  type BuildingPayee,
  type CollectionAccount,
} from "@/components/property/settings/payee/payee-settings"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

/** The browser-tab title, the tab's own name (the buildings-page pattern). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings.tabs")
  return { title: t("payee") }
}

/**
 * Payee settings (§8.5.1), manager+. The office sets its own collection account
 * (the default a tenant transferring rent is shown) and, per building, may point a
 * self-managed building at its owner's own account instead. Only CURRENT owners of
 * a building are offered as the override; the definer RPC re-checks that on save.
 */
type OwnerLink = {
  building_id: string
  owner_id: string
  owners: { name_en: string | null; name_ar: string | null } | null
}

export default async function PayeeSettingsPage() {
  const user = await requireProductRole("property", "manager")
  const locale = await resolveLocale()

  const supabase = await createServerSupabase()
  const today = new Date().toISOString().slice(0, 10)

  const [settingsRes, buildingsRes, ownersRes] = await Promise.all([
    supabase
      .from("org_settings")
      .select(
        "collection_bank_name, collection_account_name, collection_account_number, collection_iban"
      )
      .eq("org_id", user.orgId)
      .maybeSingle(),
    supabase
      .from("buildings")
      .select("id, name_en, name_ar, payee_owner_id")
      .is("deleted_at", null)
      .order("name_en", { ascending: true }),
    supabase
      .from("building_owners")
      .select("building_id, owner_id, owners(name_en, name_ar)")
      .is("ended_at", null)
      .lte("started_at", today),
  ])

  const account: CollectionAccount = {
    bankName: (settingsRes.data?.collection_bank_name as string | null) ?? "",
    accountName: (settingsRes.data?.collection_account_name as string | null) ?? "",
    accountNumber: (settingsRes.data?.collection_account_number as string | null) ?? "",
    iban: (settingsRes.data?.collection_iban as string | null) ?? "",
  }

  const ownersByBuilding = new Map<string, { id: string; name: string }[]>()
  for (const link of (ownersRes.data ?? []) as unknown as OwnerLink[]) {
    const name = displayName(link.owners?.name_en, link.owners?.name_ar, locale)
    if (!ownersByBuilding.has(link.building_id)) ownersByBuilding.set(link.building_id, [])
    ownersByBuilding.get(link.building_id)!.push({ id: link.owner_id, name })
  }

  const buildings: BuildingPayee[] = (buildingsRes.data ?? []).map((b) => ({
    id: b.id as string,
    name: displayName(b.name_en as string | null, b.name_ar as string | null, locale),
    payeeOwnerId: (b.payee_owner_id as string | null) ?? null,
    owners: ownersByBuilding.get(b.id as string) ?? [],
  }))

  return <PayeeSettings account={account} buildings={buildings} />
}
