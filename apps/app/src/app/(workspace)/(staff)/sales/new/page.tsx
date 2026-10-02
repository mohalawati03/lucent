import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { createListing } from "@/components/sales/actions"
import { ListingForm } from "@/components/sales/listing-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { loadColleagues } from "@/lib/sales/colleagues"
import { createServerSupabase } from "@/lib/supabase/server"
import { isIncomeSource } from "@/lib/units"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.listings")
  return { title: t("newTitle") }
}

type UnitRow = {
  id: string
  unit_number: string
  type: string
  sold_at: string | null
  buildings: { name_en: string; name_ar: string | null; kind: string } | null
}

export default async function NewListingPage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([getOrgContext(), resolveLocale(), searchParams])
  if (org?.isReadOnly) redirect("/sales")
  const t = await getTranslations("sales.listings")
  const isManager = hasProductRole(user, "property", "manager")

  const supabase = await createServerSupabase()
  const [unitsRes, openRes] = await Promise.all([
    supabase
      .from("units")
      .select("id, unit_number, type, sold_at, buildings(name_en, name_ar, kind)")
      .is("deleted_at", null)
      .is("archived_at", null)
      .order("unit_number", { ascending: true })
      .limit(2000),
    supabase
      .from("unit_sale_listings")
      .select("unit_id")
      .is("deleted_at", null)
      .in("status", ["for_sale", "under_offer"]),
  ])
  const listed = new Set(((openRes.data ?? []) as { unit_id: string }[]).map((r) => r.unit_id))
  const units = ((unitsRes.data ?? []) as unknown as UnitRow[])
    .filter((u) => !u.sold_at && !listed.has(u.id) && !isIncomeSource(u.type))
    .map((u) => ({
      id: u.id,
      label:
        u.buildings && u.buildings.kind !== "standalone"
          ? `${u.unit_number} · ${displayName(u.buildings.name_en, u.buildings.name_ar, locale)}`
          : u.unit_number,
    }))
  const preset = params.unit && units.some((u) => u.id === params.unit) ? params.unit : undefined
  const colleagues = isManager ? await loadColleagues(locale) : []

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("newTitle")} description={t("newSubtitle")} />
      <ListingForm
        mode="create"
        action={createListing}
        units={units}
        colleagues={colleagues}
        defaults={{ agent_user_id: user.id }}
        presetUnitId={preset}
        cancelHref="/sales"
        doneHref={(id) => `/sales/${id}`}
      />
    </div>
  )
}
