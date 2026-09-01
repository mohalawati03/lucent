import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateBuilding } from "@/components/property/buildings/actions"
import { BuildingForm, type BuildingDefaults } from "@/components/property/buildings/building-form"
import { PageHeader } from "@/components/shared/page-header"
import { requireProductRole } from "@/lib/auth"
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
  await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) redirect(`/buildings/${id}`)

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
    </div>
  )
}
