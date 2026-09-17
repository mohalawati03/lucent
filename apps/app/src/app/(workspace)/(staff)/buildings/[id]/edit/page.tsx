import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateBuilding } from "@/components/property/buildings/actions"
import { BuildingForm, type BuildingDefaults } from "@/components/property/buildings/building-form"
import { BuildingSaleToggle } from "@/components/property/sales/building-sale-toggle"
import { PageHeader } from "@/components/shared/page-header"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

const asString = (value: unknown) => (value == null ? "" : String(value))

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.buildings")
  return { title: t("editTitle") }
}

export default async function EditBuildingPage({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect(`/buildings/${id}`)
  const canToggleSale = hasProductRole(user, "property", "manager")

  const t = await getTranslations("property.buildings")
  const supabase = await createServerSupabase()

  const [baseRes, internalRes] = await Promise.all([
    supabase
      .from("buildings")
      .select(
        "id, name_en, name_ar, address_en, address_ar, area, governorate, year_built, latitude, longitude"
      )
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    // Withheld columns come back through the staff-gated internal view.
    supabase
      .from("buildings_internal")
      .select("municipality_number, plot_number, notes")
      .eq("id", id)
      .maybeSingle(),
  ])

  const base = baseRes.data as Record<string, unknown> | null
  if (!base) notFound()
  const internal = (internalRes.data ?? {}) as Record<string, unknown>

  // The sale-enabled switch (step: unit sales). Its own probe, never a column on
  // the base read above: sale_enabled arrives with 0044, and naming it there
  // would 42703 the whole page on a pre-0044 database. A failed probe simply
  // hides the switch until the migration lands. Manager+ only.
  let saleToggle: { available: boolean; enabled: boolean } = {
    available: false,
    enabled: false,
  }
  if (canToggleSale) {
    const saleRes = await supabase
      .from("buildings")
      .select("sale_enabled")
      .eq("id", id)
      .maybeSingle()
    if (!saleRes.error) {
      saleToggle = { available: true, enabled: saleRes.data?.sale_enabled === true }
    }
  }

  const defaults: BuildingDefaults = {
    name_en: asString(base.name_en),
    name_ar: asString(base.name_ar),
    address_en: asString(base.address_en),
    address_ar: asString(base.address_ar),
    area: asString(base.area),
    governorate: asString(base.governorate),
    municipality_number: asString(internal.municipality_number),
    plot_number: asString(internal.plot_number),
    year_built: asString(base.year_built),
    latitude: asString(base.latitude),
    longitude: asString(base.longitude),
    notes: asString(internal.notes),
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("editTitle")} description={defaults.name_en} />
      <BuildingForm
        action={updateBuilding.bind(null, id)}
        mode="edit"
        defaults={defaults}
        cancelHref={`/buildings/${id}`}
      />
      {saleToggle.available && (
        <div className="mt-4">
          <BuildingSaleToggle buildingId={id} enabled={saleToggle.enabled} />
        </div>
      )}
    </div>
  )
}
